<template>
  <!-- Fuegos artificiales de Año Nuevo sobre la portada: unos segundos, una vez por visita y dia.
       No reciben toques: la carta se puede usar mientras tanto. -->
  <Teleport to="body">
    <div v-if="greeting" class="fireworks" :class="{ on: visible }" aria-hidden="true">
      <canvas ref="canvas" />
      <p class="greeting" :class="{ on: greetingVisible, long: greeting.length > 4 }">
        <span>Feliz</span>
        <strong>{{ greeting }}</strong>
      </p>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { newYearGreeting } from "~/composables/useChristmas";

const DURATION = 7500;
const COLORS = ["#ffd98a", "#8ccfca", "#f3ead0", "#ff8a70", "#c99f78"];
const SPARKS = 70;

const canvas = ref<HTMLCanvasElement | null>(null);
const greeting = ref<string | null>(null);
const visible = ref(false);
const greetingVisible = ref(false);

let frameId = 0;
let timers: ReturnType<typeof setTimeout>[] = [];
const later = (fn: () => void, ms: number) => timers.push(setTimeout(fn, ms));

/** Una vez por visita y dia: quien siga con la web abierta el 1 ve tambien los de ese dia. */
function firstTime(text: string) {
  try {
    const key = "lq_new_year";
    if (sessionStorage.getItem(key) === text) return false;
    sessionStorage.setItem(key, text);
  } catch {
    // Sin almacenamiento (navegacion privada): se enseñan igual
  }
  return true;
}

async function start() {
  // En una pestaña de fondo no se verian: se espera a que se abra
  if (document.hidden) {
    document.addEventListener("visibilitychange", start, { once: true });
    return;
  }
  const text = newYearGreeting();
  if (!text || !firstTime(text)) return;
  greeting.value = text;
  await nextTick();
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  later(() => (visible.value = true), 50);
  later(() => (greetingVisible.value = true), reduced ? 50 : 1500);
  later(() => (visible.value = false), DURATION - 800);
  later(() => {
    cancelAnimationFrame(frameId);
    greeting.value = null;
  }, DURATION + 200);
  if (!reduced) launch();
}

function launch() {
  const el = canvas.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx) return;
  const width = el.clientWidth;
  const height = el.clientHeight;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  el.width = width * ratio;
  el.height = height * ratio;
  ctx.scale(ratio, ratio);

  const small = width < 600;
  const count = small ? 9 : 14;
  const force = small ? 0.8 : 1.15;
  const rockets = Array.from({ length: count }, (_, i) => ({
    at: 300 + (i * (DURATION - 2600)) / count + Math.random() * 200,
    x: width * (0.12 + 0.76 * Math.random()),
    y: height * (0.12 + 0.38 * Math.random()),
    color: COLORS[i % COLORS.length]!,
    burst: false,
  }));
  let sparks: { x: number; y: number; vx: number; vy: number; color: string; life: number; max: number }[] = [];

  const dot = (x: number, y: number, r: number, color: string, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };

  const begin = performance.now();
  let last = begin;
  const frame = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    const elapsed = now - begin;
    last = now;
    // Se borra poco a poco lo pintado antes: es lo que deja la estela
    ctx.globalCompositeOperation = "destination-out";
    ctx.globalAlpha = 1;
    ctx.fillStyle = `rgba(0, 0, 0, ${1 - Math.pow(0.0025, dt)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = "lighter";
    for (const rocket of rockets) {
      if (rocket.burst || elapsed < rocket.at) continue;
      const progress = Math.min(1, (elapsed - rocket.at) / 750);
      dot(rocket.x, height + (rocket.y - height) * (1 - (1 - progress) ** 2), 1.8, "#ffe9c0", 0.9);
      if (progress < 1) continue;
      rocket.burst = true;
      for (let i = 0; i < SPARKS; i++) {
        // Una de cada tres, clara y mas lenta: hace el corazon del estallido
        const inner = i % 3 === 0;
        const angle = (i / SPARKS) * Math.PI * 2 + Math.random() * 0.1;
        const speed = (inner ? 105 : 190) * force * (0.85 + Math.random() * 0.3);
        sparks.push({
          x: rocket.x,
          y: rocket.y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          color: inner ? "#fff3d6" : rocket.color,
          life: 0,
          max: 1.2 + Math.random() * 0.7,
        });
      }
    }
    const drag = Math.pow(0.22, dt);
    sparks = sparks.filter((s) => (s.life += dt) < s.max);
    for (const s of sparks) {
      s.vx *= drag;
      s.vy = s.vy * drag + 70 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      dot(s.x, s.y, 1.7, s.color, 1 - s.life / s.max);
    }
    frameId = requestAnimationFrame(frame);
  };
  frameId = requestAnimationFrame(frame);
}

onMounted(start);
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", start);
  cancelAnimationFrame(frameId);
  timers.forEach(clearTimeout);
  timers = [];
});
</script>

<style scoped>
.fireworks {
  position: fixed;
  inset: 0;
  z-index: 200;
  pointer-events: none;
  background: rgba(15, 11, 8, 0.62);
  opacity: 0;
  transition: opacity 0.8s ease;
}
.fireworks.on { opacity: 1; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.greeting {
  position: absolute;
  inset: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  font-family: var(--font-futura-text);
  font-weight: 900;
  line-height: 1;
  text-align: center;
  text-shadow: 0 2px 18px #000;
  opacity: 0;
  transform: scale(0.85);
  transition: opacity 0.7s ease, transform 0.9s cubic-bezier(0.2, 1.4, 0.4, 1);
}
.greeting.on { opacity: 1; transform: none; }
.greeting span { font-size: 24px; }
.greeting strong { font-size: 84px; font-weight: 900; color: #ffd98a; }
/* «Año Nuevo» no cabe en el celular al tamaño del año */
.greeting.long strong { font-size: clamp(48px, 15vw, 84px); }
@media (prefers-reduced-motion: reduce) {
  .fireworks, .greeting { transition: none; }
  .greeting { transform: none; }
}
</style>
