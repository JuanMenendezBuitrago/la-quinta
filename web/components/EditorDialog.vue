<template>
  <dialog
    ref="dialog"
    class="editor-dialog"
    :class="{ narrow }"
    tabindex="-1"
    :aria-labelledby="titleId"
    @click.self="onBackdrop"
    @cancel="onCancel"
    @close="onClosed"
  >
    <template v-if="shown">
      <div class="dialog-head">
        <div class="dialog-title">
          <h2 :id="titleId">{{ title }}</h2>
          <span v-if="subtitle" class="muted">{{ subtitle }}</span>
        </div>
        <button type="button" class="dialog-close" aria-label="Cerrar sin guardar" title="Cerrar sin guardar" :disabled="busy" @click="emit('close')">
          <X :size="22" :stroke-width="2" aria-hidden="true" />
        </button>
      </div>
      <div class="dialog-body"><slot /></div>
    </template>
  </dialog>
</template>

<script setup lang="ts">
/**
 * Modal con un formulario (recetas, elaboraciones, lista de la compra; `narrow`, los cortos). Lo abre y cierra `open`; pide cerrarse con
 * «close». Mientras guarda (`busy`) no se cierra, y con cambios sin guardar (`dirty`) un toque fuera
 * no hace nada, para no perderlos sin querer: queda la X.
 */
import { X } from "lucide-vue-next";
import { useDialogContent } from "~/composables/useDialogContent";

const props = defineProps<{ open: boolean; title: string; subtitle?: string; busy?: boolean; dirty?: boolean; narrow?: boolean }>();
const emit = defineEmits<{ close: [] }>();

const titleId = useId();
const dialog = ref<HTMLDialogElement | null>(null);
const shown = useDialogContent(dialog, () => props.open, { focusDialog: true });

function onBackdrop() {
  if (!props.busy && !props.dirty) emit("close");
}
function onCancel(event: Event) {
  if (props.busy) event.preventDefault();
}
function onClosed() {
  // Cerrado por el navegador (Esc, atras)
  if (props.open && !dialog.value?.open) emit("close");
}
</script>

<style scoped>
.editor-dialog {
  width: min(720px, calc(100vw - 24px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  overscroll-behavior: contain;
}
.editor-dialog.narrow { width: min(480px, calc(100vw - 24px)); }
.editor-dialog:focus { outline: none; }
.editor-dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
.dialog-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: flex-start; gap: 10px; padding: 16px 12px 10px 20px; background: var(--surface); }
.dialog-title { flex: 1; min-width: 0; }
.dialog-title h2 { margin: 0; font-size: 20px; overflow-wrap: anywhere; }
.dialog-close { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; margin-top: -8px; border: none; border-radius: 8px; background: transparent; color: var(--text-muted); cursor: pointer; }
.dialog-close:hover:not(:disabled) { color: var(--text); }
.dialog-close:disabled { opacity: 0.45; }
.dialog-body { padding: 4px 20px 0; }
@media (max-width: 560px) {
  .dialog-head { padding-left: 14px; }
  .dialog-body { padding-left: 14px; padding-right: 14px; }
}
</style>
