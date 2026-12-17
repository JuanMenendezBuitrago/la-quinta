// Aviso sonoro de "pedido nuevo" para el panel de personal: dos notas cortas.
//
// Se reproduce con un <audio> de un WAV corto generado aqui (sin archivo), no con Web Audio. En la
// tablet del local suena Spotify a la vez: en Chrome para Android, Web Audio pide el foco de audio
// completo y Spotify se pausa (y no vuelve solo). Un <audio> de menos de 5 segundos cuenta como
// sonido breve: Chrome pide el foco solo un momento y deja bajar el volumen a los demas, asi que
// Spotify se atenua un instante y sigue. Ademas, donde existe la Audio Session API, se declara el
// sonido como "ambient" (se mezcla con el de otras apps en vez de interrumpirlas).

let chime: HTMLAudioElement | null = null;
let chimeUrl: string | null = null;

/** WAV mono de 16 bits con las dos notas (660 y 880 Hz) y su envolvente corta, como antes. */
function buildChimeWav(): Blob {
  const rate = 22050;
  const notes = [
    { freq: 660, start: 0 },
    { freq: 880, start: 0.14 },
  ];
  const length = Math.ceil(rate * 0.36);
  const samples = new Float32Array(length);
  for (const { freq, start } of notes) {
    const from = Math.floor(start * rate);
    const to = Math.min(length, from + Math.floor(0.2 * rate));
    for (let i = from; i < to; i++) {
      const t = (i - from) / rate;
      // Ataque de 20 ms y caida exponencial (sin "click" al empezar ni al acabar).
      const env = t < 0.02 ? (t / 0.02) * 0.2 : 0.2 * Math.pow(0.001 / 0.2, (t - 0.02) / 0.16);
      samples[i] += Math.sin(2 * Math.PI * freq * t) * (t < 0.18 ? env : env * Math.max(0, (0.2 - t) / 0.02));
    }
  }
  const buffer = new ArrayBuffer(44 + length * 2);
  const view = new DataView(buffer);
  const text = (offset: number, s: string) => [...s].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, length * 2, true);
  for (let i = 0; i < length; i++) view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 0x7fff, true);
  return new Blob([buffer], { type: "audio/wav" });
}

function getChime(): HTMLAudioElement | null {
  if (!import.meta.client) return null;
  if (!chime) {
    // Que el sonido de la web se mezcle con el de otras apps (Spotify) en vez de cortarlo.
    const session = (navigator as any).audioSession;
    if (session && "type" in session) session.type = "ambient";
    chimeUrl = URL.createObjectURL(buildChimeWav());
    chime = new Audio(chimeUrl);
    chime.preload = "auto";
  }
  return chime;
}

/**
 * Prepara el sonido tras un gesto real del usuario (los navegadores solo dejan sonar despues de
 * uno). Llamarla de forma SINCRONA dentro del propio handler (p. ej. el boton de "Entrar"). Solo
 * carga el audio: no lo reproduce, para no tocar la musica que este sonando.
 */
export function primeAudio() {
  try {
    getChime()?.load();
  } catch {
    // sin soporte de audio, sencillamente no habra sonido
  }
}

/** Tono corto de aviso (dos notas ascendentes). Nunca lanza: un fallo de audio no debe
 * interrumpir el flujo de pedidos. */
export function playNewOrderChime() {
  try {
    const audio = getChime();
    if (!audio) return;
    audio.currentTime = 0;
    // Sin gesto previo el navegador lo rechaza: se ignora (queda el aviso visual y la notificacion).
    void audio.play().catch(() => {});
  } catch {
    // el aviso visual (pulso en la tarjeta) sigue funcionando aunque falle el sonido
  }
}
