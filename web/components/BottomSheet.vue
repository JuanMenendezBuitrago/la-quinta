<template>
  <!-- Celular: panel que sube desde abajo, con asa para bajarlo arrastrando. Lo usan las
       personalizaciones de «Tomar pedido» y los desplegables (SelectSheet). Se abre con open(). -->
  <dialog
    ref="dialog"
    class="bottom-sheet"
    tabindex="-1"
    autofocus
    :class="{ dragging: dragStartY !== null }"
    :style="dragY ? { transform: `translateY(${dragY}px)` } : undefined"
    :aria-labelledby="`${uid}-title`"
    @click.self="close"
    @close="onClosed"
  >
    <!-- Asa: arrastrandola hacia abajo se cierra el panel -->
    <div class="sheet-grab" @pointerdown="onDragStart" @pointermove="onDragMove" @pointerup="onDragEnd" @pointercancel="onDragEnd">
      <div class="sheet-handle" aria-hidden="true" />
      <div class="sheet-head">
        <h2 :id="`${uid}-title`">{{ title }}</h2>
        <button type="button" class="sheet-close" aria-label="Cerrar" @click="close">×</button>
      </div>
    </div>
    <div class="sheet-body"><slot /></div>
  </dialog>
</template>

<script setup lang="ts">
import { dialogExit } from "~/composables/useDialogContent";

defineProps<{ title: string }>();
/** Cuando ya no se ve: entonces se puede quitar el contenido. */
const emit = defineEmits<{ closed: [] }>();

const uid = useId();
const dialog = ref<HTMLDialogElement | null>(null);

function open() {
  if (!dialog.value || dialog.value.open) return;
  dialog.value.showModal();
  dialog.value.focus(); // en el panel y no en la ×, que se veria con borde
}
function close() {
  dialog.value?.close();
}
async function onClosed() {
  await dialogExit(dialog.value);
  if (dialog.value?.open) return; // abierto otra vez mientras se iba
  dragY.value = 0;
  dragStartY.value = null;
  emit("closed");
}

// --- Arrastrar hacia abajo para cerrar ---
const dragY = ref(0);
const dragStartY = ref<number | null>(null);
let dragStartTime = 0;

function onDragStart(event: PointerEvent) {
  if ((event.target as HTMLElement).closest("button")) return; // la × cierra con su clic
  dragStartY.value = event.clientY;
  dragStartTime = event.timeStamp;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function onDragMove(event: PointerEvent) {
  if (dragStartY.value === null) return;
  dragY.value = Math.max(0, event.clientY - dragStartY.value); // hacia arriba no se mueve
}
function onDragEnd(event: PointerEvent) {
  if (dragStartY.value === null) return;
  const distance = dragY.value;
  const speed = distance / Math.max(event.timeStamp - dragStartTime, 1); // px/ms
  const height = dialog.value?.offsetHeight ?? 400;
  dragStartY.value = null;
  // Se cierra si se baja una cuarta parte o con un gesto rapido; si no, vuelve a su sitio.
  if (distance > Math.min(120, height / 4) || (distance > 30 && speed > 0.5)) {
    dragY.value = height;
    setTimeout(close, 180);
  } else {
    dragY.value = 0;
  }
}

defineExpose({ open, close });
</script>

<!-- Sin scoped: las opciones (.sheet-option) las pone quien usa el panel, en el hueco -->
<style>
.bottom-sheet {
  /* Pegado abajo, a todo el ancho: posicion explicita, sin depender de los margenes del navegador */
  position: fixed;
  inset: auto 0 0 0;
  margin: 0;
  width: 100%;
  max-width: none;
  height: auto;
  max-height: 85dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: 0;
  border: none;
  border-top: 1px solid var(--field-border);
  border-radius: 16px 16px 0 0;
  background: var(--surface);
  color: var(--text);
  /* Sube desde abajo y se va por donde vino (la transicion, en assets/main.css) */
  --dialog-hidden: translateY(100%);
  --dialog-hidden-opacity: 1;
}
.bottom-sheet::backdrop { background: rgba(0, 0, 0, 0.5); }
.bottom-sheet.dragging { transition: none; }
/* Al abrirse, el foco va al propio panel (autofocus): sin el anillo azul que el movil pinta
   alrededor, ni sobre la primera opcion. Con teclado, las opciones si lo muestran. */
.bottom-sheet:focus, .bottom-sheet:focus-visible { outline: none; }
.bottom-sheet button { -webkit-tap-highlight-color: transparent; }
.bottom-sheet button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* Zona del asa: arrastrable con el dedo (sin que el navegador lo tome por scroll) y siempre a la
   vista aunque la lista sea larga */
.sheet-grab {
  position: sticky;
  top: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 16px;
  background: var(--surface);
  touch-action: none;
  cursor: grab;
}
.sheet-handle { width: 40px; height: 5px; margin: 4px auto 0; border-radius: 3px; background: var(--field-border); }
.sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sheet-head h2 { margin: 0; font-size: 20px; overflow-wrap: anywhere; }
.sheet-close {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}
.sheet-body { padding: 4px 16px calc(16px + env(safe-area-inset-bottom)); }
.sheet-options { display: flex; flex-direction: column; gap: 6px; }
.sheet-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 10px 14px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;
}
.sheet-option-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sheet-option.selected { border: 2px solid var(--accent); font-weight: 700; }
.sheet-check { color: var(--accent); flex-shrink: 0; }
</style>
