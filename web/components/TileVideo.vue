<template>
  <video v-if="wanted" ref="video" class="tile-video" :class="{ ready }" :src="src" muted autoplay loop playsinline preload="auto" disablepictureinpicture aria-hidden="true" tabindex="-1" @playing="ready = true" @canplay="sync" />
  <span v-else ref="marker" class="tile-video" aria-hidden="true" />
</template>

<script setup lang="ts">
/**
 * Video de un producto en su casilla de la carta, encima de su fotograma fijo. No descarga nada hasta
 * que la casilla se ve, y se para al salir de la pantalla o con `paused`. Con ahorro de datos, una
 * conexion muy lenta (2G) o «reducir movimiento» no se carga: se queda el fotograma. Si el navegador
 * no lo deja empezar solo (iPhone en modo de bajo consumo), empieza con el primer toque en la pagina.
 */
const props = defineProps<{ src: string; paused?: boolean }>();

const video = ref<HTMLVideoElement | null>(null);
const marker = ref<HTMLElement | null>(null);
const wanted = ref(false);
const visible = ref(false);
const ready = ref(false);
let observer: IntersectionObserver | null = null;
// El navegador no lo dejo empezar: se reintenta cuando haya un gesto.
let blocked = false;
const GESTURES = ["touchend", "click", "keydown"] as const;

onMounted(() => {
  const connection = (navigator as any).connection;
  if (connection?.saveData || /2g/.test(connection?.effectiveType ?? "")) return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  // Se mira la casilla entera, que no cambia al pasar de la marca al video.
  const tile = marker.value?.parentElement;
  if (!tile) return;
  observer = new IntersectionObserver(([entry]) => {
    visible.value = entry.isIntersecting;
    if (entry.isIntersecting) wanted.value = true;
  }, { threshold: 0.5 });
  observer.observe(tile);
});

function sync() {
  const el = video.value;
  if (!el) return;
  // Vue solo pone la propiedad `muted`; algunos moviles miran el atributo para dejar que empiece solo.
  el.defaultMuted = true;
  el.muted = true;
  if (!visible.value || props.paused || document.hidden) return el.pause();
  if (!el.paused) return;
  el.play().then(
    () => { blocked = false; },
    (err: DOMException) => { if (err.name === "NotAllowedError") blocked = true; }
  );
}
const onGesture = () => { if (blocked) sync(); };

onMounted(() => {
  // Al volver a la pagina (otra app, otra pestaña, boton atras) el movil lo deja parado.
  document.addEventListener("visibilitychange", sync);
  window.addEventListener("pageshow", sync);
  for (const g of GESTURES) document.addEventListener(g, onGesture, { passive: true });
});
onBeforeUnmount(() => {
  observer?.disconnect();
  document.removeEventListener("visibilitychange", sync);
  window.removeEventListener("pageshow", sync);
  for (const g of GESTURES) document.removeEventListener(g, onGesture);
});

watch([video, visible, () => props.paused], sync, { flush: "post" });
watch(() => props.src, () => { ready.value = false; });
</script>

<style scoped>
/* Los toques llegan a la foto de debajo, que abre la ficha */
.tile-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; opacity: 0; transition: opacity 0.3s; }
.tile-video.ready { opacity: 1; }
</style>
