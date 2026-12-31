<template>
  <video v-if="wanted" ref="video" class="tile-video" :class="{ ready }" :src="src" muted loop playsinline preload="auto" disablepictureinpicture aria-hidden="true" tabindex="-1" @playing="ready = true" />
  <span v-else ref="marker" class="tile-video" aria-hidden="true" />
</template>

<script setup lang="ts">
/**
 * Video de un producto en su casilla de la carta, encima de su fotograma fijo. No descarga nada hasta
 * que la casilla se ve, y se para al salir de la pantalla o con `paused`. Con ahorro de datos, una
 * conexion lenta o «reducir movimiento» no se carga: se queda el fotograma.
 */
const props = defineProps<{ src: string; paused?: boolean }>();

const video = ref<HTMLVideoElement | null>(null);
const marker = ref<HTMLElement | null>(null);
const wanted = ref(false);
const visible = ref(false);
const ready = ref(false);
let observer: IntersectionObserver | null = null;

onMounted(() => {
  const connection = (navigator as any).connection;
  if (connection?.saveData || /2g|3g/.test(connection?.effectiveType ?? "")) return;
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
onBeforeUnmount(() => observer?.disconnect());

watch([video, visible, () => props.paused], () => {
  const el = video.value;
  if (!el) return;
  el.muted = true; // sin el atributo puesto por codigo, algunos navegadores no dejan que empiece solo
  if (visible.value && !props.paused) el.play().catch(() => {});
  else el.pause();
}, { flush: "post" });
watch(() => props.src, () => { ready.value = false; });
</script>

<style scoped>
/* Los toques llegan a la foto de debajo, que abre la ficha */
.tile-video { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; pointer-events: none; opacity: 0; transition: opacity 0.3s; }
.tile-video.ready { opacity: 1; }
</style>
