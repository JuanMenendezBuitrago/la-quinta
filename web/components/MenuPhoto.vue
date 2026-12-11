<template>
  <!-- Una sola raiz (img o span): las clases de tamaño del padre y su estilo scoped valen para las dos. -->
  <img v-if="!broken && src" ref="img" v-bind="$attrs" class="menu-photo-img" :src="currentSrc" :alt="alt ?? name" @error="onError" />
  <span
    v-else
    :class="[$attrs.class, 'menu-photo-fallback']"
    :style="$attrs.style as any"
    role="img"
    :aria-label="name ? `${name} (sin foto)` : 'Sin foto'"
    :title="name || undefined"
  >
    <span class="menu-photo-initial" aria-hidden="true">{{ initial }}</span>
  </span>
</template>

<script setup lang="ts">
/**
 * Foto de un producto. Si no carga, se pide una vez mas (por si fue un corte de la conexion) y, si
 * vuelve a fallar, se pinta un fondo de la marca con la inicial del producto, del mismo tamaño
 * (las clases del padre pasan a los dos). El fondo no lleva los eventos del padre: sin foto no hay
 * vista ampliada que abrir. Avisa con "broken" para que gestion sepa que fotos fallan.
 */
defineOptions({ inheritAttrs: false });

const props = defineProps<{ src: string | null | undefined; name: string; alt?: string }>();
const emit = defineEmits<{ broken: [] }>();

const img = ref<HTMLImageElement | null>(null);
const retried = ref(false);
const broken = ref(false);

const currentSrc = computed(() => {
  if (!props.src || !retried.value) return props.src ?? undefined;
  return `${props.src}${props.src.includes("?") ? "&" : "?"}reintento=1`;
});

const initial = computed(() => (props.name.match(/[\p{L}\p{N}]/u)?.[0] ?? "·").toLocaleUpperCase("es"));

function onError() {
  if (!retried.value) {
    retried.value = true;
    return;
  }
  broken.value = true;
  emit("broken");
}

// La pagina llega pintada del servidor: si la foto fallo antes de que Vue escuchara el evento, el
// error no llega. Se mira al montar.
onMounted(() => {
  const el = img.value;
  if (el && el.complete && el.naturalWidth === 0) onError();
});

// Otra foto (p. ej. al cambiarla en "Carta"): se vuelve a intentar desde cero.
watch(
  () => props.src,
  () => {
    retried.value = false;
    broken.value = false;
  }
);
</script>

<style scoped>
/* Mientras se reintenta, sin el nombre en texto encima del hueco (el lector de pantalla si lo lee) */
.menu-photo-img { color: transparent; }
.menu-photo-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  container-type: size;
  background:
    radial-gradient(circle at 30% 25%, rgba(140, 207, 202, 0.22), transparent 60%),
    linear-gradient(145deg, var(--accent-soft), var(--surface-alt));
  color: var(--accent);
  /* Sin foto no hay vista ampliada (la clase del padre puede traer cursor: zoom-in) */
  cursor: default !important;
  user-select: none;
}
.menu-photo-initial {
  font-family: var(--font-futura-text);
  font-weight: 900;
  font-size: 40cqmin;
  line-height: 1;
  opacity: 0.7;
  /* En las tarjetas de la carta el nombre va abajo: la letra, un poco por encima del centro */
  transform: translateY(-8%);
}
</style>
