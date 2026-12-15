<template>
  <!-- Elegir que parte de la foto se ve en el avatar: se arrastra la foto (raton, dedo o flechas) y
       se acerca con la barra, la rueda, pellizcando o con +/−. Se abre con open(bitmap) y
       "Guardar" emite confirm(recorte en pixeles de la imagen); quien lo usa sube la foto y cierra
       con close() (o muestra el error con la prop `error`). Al cerrarse libera la imagen y emite closed. -->
  <dialog ref="dialog" class="crop-dialog" aria-labelledby="crop-dialog-title" @click.self="close" @close="onClosed">
    <form class="crop-dialog-body" @submit.prevent="confirm">
      <div class="crop-dialog-head">
        <h2 id="crop-dialog-title">Ajusta tu foto</h2>
        <button type="button" class="close" aria-label="Cerrar" @click="close">×</button>
      </div>

      <canvas
        ref="canvas"
        class="stage"
        :width="CANVAS_SIDE"
        :height="CANVAS_SIDE"
        tabindex="0"
        role="img"
        aria-label="Parte de la foto que se verá en el avatar"
        :aria-describedby="`${uid}-hint`"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        @wheel.prevent="onWheel"
        @keydown="onKeydown"
      />
      <p :id="`${uid}-hint`" class="muted hint">Arrastra la foto para encuadrarla dentro del círculo.</p>

      <label class="zoom">
        <ZoomOut :size="18" :stroke-width="1.8" aria-hidden="true" />
        <span class="visually-hidden">Zoom</span>
        <input v-model.number="zoom" type="range" min="1" :max="maxZoom" step="0.01" :disabled="maxZoom <= 1" />
        <ZoomIn :size="18" :stroke-width="1.8" aria-hidden="true" />
      </label>

      <p v-if="error" class="muted error" role="alert">{{ error }}</p>

      <div class="actions">
        <button class="button" type="submit" :disabled="busy || !bitmap">{{ busy ? "Guardando…" : "Guardar" }}</button>
        <button class="button secondary" type="button" :disabled="busy" @click="close">Cancelar</button>
      </div>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { ZoomIn, ZoomOut } from "lucide-vue-next";
import { centeredCrop, type AvatarCrop } from "~/composables/useAvatar";

defineProps<{ busy?: boolean; error?: string | null }>();
const emit = defineEmits<{ confirm: [crop: AvatarCrop]; closed: [] }>();

/** Resolucion interna del lienzo (se ve a ~300 px: nitido en pantallas 2x). */
const CANVAS_SIDE = 600;

const uid = useId();
const dialog = ref<HTMLDialogElement | null>(null);
const canvas = ref<HTMLCanvasElement | null>(null);
const bitmap = shallowRef<ImageBitmap | null>(null);
const crop = ref<AvatarCrop>({ x: 0, y: 0, side: 1 });

const minDim = computed(() => (bitmap.value ? Math.min(bitmap.value.width, bitmap.value.height) : 1));
// Hasta 5x, pero sin bajar de ~96 px de foto (mas cerca solo se veria borroso).
const maxZoom = computed(() => Math.max(1, Math.min(5, minDim.value / 96)));
const zoom = computed({
  get: () => minDim.value / crop.value.side,
  set: (value: number) => setSide(minDim.value / value),
});

/** Mantiene el recorte dentro de la foto y con un tamaño valido. */
function clamp(next: AvatarCrop): AvatarCrop {
  const img = bitmap.value;
  if (!img) return next;
  const side = Math.min(Math.max(next.side, minDim.value / maxZoom.value), minDim.value);
  return {
    side,
    x: Math.min(Math.max(next.x, 0), img.width - side),
    y: Math.min(Math.max(next.y, 0), img.height - side),
  };
}

/** Cambia el tamaño del recorte sin mover el punto de la foto que esta en (fx, fy) del lienzo (0-1). */
function setSide(side: number, fx = 0.5, fy = 0.5) {
  const c = crop.value;
  const next = clamp({ ...c, side });
  crop.value = clamp({ side: next.side, x: c.x + fx * c.side - fx * next.side, y: c.y + fy * c.side - fy * next.side });
}

/** Mueve la foto dx, dy fracciones del lienzo (positivo: la foto va a la derecha/abajo). */
function pan(dx: number, dy: number) {
  const c = crop.value;
  crop.value = clamp({ ...c, x: c.x - dx * c.side, y: c.y - dy * c.side });
}

function draw() {
  const ctx = canvas.value?.getContext("2d");
  const img = bitmap.value;
  if (!ctx || !img) return;
  const { x, y, side } = crop.value;
  const s = CANVAS_SIDE;
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = "#faf6ce";
  ctx.fillRect(0, 0, s, s);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, x, y, side, side, 0, 0, s, s);
  // Fuera del circulo, oscurecido: el avatar se muestra redondo.
  ctx.beginPath();
  ctx.rect(0, 0, s, s);
  ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(0, 0, 0, 0.5)";
  ctx.fill("evenodd");
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s / 2 - 2, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
  ctx.stroke();
}
watch([crop, bitmap], draw);

// --- Arrastrar y pellizcar ---
const pointers = new Map<number, { x: number; y: number }>();

function stageSize() {
  return canvas.value?.getBoundingClientRect().width || CANVAS_SIDE;
}
function relative(p: { x: number; y: number }) {
  const rect = canvas.value!.getBoundingClientRect();
  return { fx: (p.x - rect.left) / rect.width, fy: (p.y - rect.top) / rect.height };
}

function onPointerDown(event: PointerEvent) {
  canvas.value?.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
}
function onPointerMove(event: PointerEvent) {
  const prev = pointers.get(event.pointerId);
  if (!prev) return;
  const now = { x: event.clientX, y: event.clientY };
  const size = stageSize();
  if (pointers.size === 1) {
    pan((now.x - prev.x) / size, (now.y - prev.y) / size);
  } else if (pointers.size === 2) {
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)![1];
    const before = Math.hypot(prev.x - other.x, prev.y - other.y);
    const after = Math.hypot(now.x - other.x, now.y - other.y);
    // El dedo que se mueve arrastra la mitad del punto medio; el zoom, alrededor de ese punto.
    pan((now.x - prev.x) / 2 / size, (now.y - prev.y) / 2 / size);
    const mid = relative({ x: (now.x + other.x) / 2, y: (now.y + other.y) / 2 });
    if (before > 0 && after > 0) setSide((crop.value.side * before) / after, mid.fx, mid.fy);
  }
  pointers.set(event.pointerId, now);
}
function onPointerUp(event: PointerEvent) {
  pointers.delete(event.pointerId);
}

function onWheel(event: WheelEvent) {
  const { fx, fy } = relative({ x: event.clientX, y: event.clientY });
  setSide(crop.value.side * Math.exp(event.deltaY * 0.0015), fx, fy);
}

function onKeydown(event: KeyboardEvent) {
  const step = event.shiftKey ? 0.2 : 0.05;
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [step, 0],
    ArrowRight: [-step, 0],
    ArrowUp: [0, step],
    ArrowDown: [0, -step],
  };
  if (moves[event.key]) pan(...moves[event.key]!);
  else if (event.key === "+" || event.key === "=") setSide(crop.value.side / 1.1);
  else if (event.key === "-") setSide(crop.value.side * 1.1);
  else return;
  event.preventDefault();
}

// --- Abrir y cerrar ---
/** Abre con la foto ya cargada (ver loadAvatarImage); el dialogo se queda la imagen y la libera al cerrar. */
function open(image: ImageBitmap) {
  bitmap.value?.close();
  bitmap.value = image;
  crop.value = centeredCrop(image.width, image.height);
  pointers.clear();
  dialog.value?.showModal();
  nextTick(draw);
}
function close() {
  dialog.value?.close();
}
function onClosed() {
  pointers.clear();
  bitmap.value?.close();
  bitmap.value = null;
  emit("closed");
}
function confirm() {
  if (bitmap.value) emit("confirm", { ...crop.value });
}
onBeforeUnmount(() => bitmap.value?.close());

/** La imagen abierta (para recortarla al guardar). */
defineExpose({ open, close, bitmap });
</script>

<style scoped>
.crop-dialog {
  width: min(380px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
}
.crop-dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
.crop-dialog-body { display: flex; flex-direction: column; gap: 12px; padding: 18px 20px 20px; }
.crop-dialog-head { display: flex; align-items: center; justify-content: space-between; }
.crop-dialog-head h2 { margin: 0; }
.close {
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}
.stage {
  display: block;
  width: 100%;
  max-width: 300px;
  aspect-ratio: 1;
  margin: 0 auto;
  border-radius: 8px;
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.stage:active { cursor: grabbing; }
.stage:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.hint { font-size: 12.5px; margin: 0; text-align: center; }
.zoom { display: flex; align-items: center; gap: 10px; color: var(--text-muted); }
.zoom input { flex: 1; min-width: 0; accent-color: var(--accent); }
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.error { color: var(--danger); margin: 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.actions .button { min-height: 44px; }
</style>
