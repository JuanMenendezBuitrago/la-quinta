<template>
  <!-- QR de la carta publica, para enseñarselo al cliente en la tablet o el movil y que lo escanee
       con su camara. Se abre con open(); se cierra con la ×, pulsando fuera o con Escape. -->
  <dialog ref="dialog" class="qr-dialog" aria-labelledby="qr-dialog-title" autofocus @click.self="close">
    <div class="qr-dialog-body">
      <div class="qr-dialog-head">
        <h2 id="qr-dialog-title">Nuestra carta</h2>
        <button type="button" class="close" aria-label="Cerrar" @click="close">×</button>
      </div>
      <p class="muted hint">Escanéalo con la cámara del móvil</p>
      <!-- Fondo blanco y modulos negros siempre (tambien en modo oscuro): asi lo leen todas las camaras -->
      <div class="qr" role="img" :aria-label="`Código QR de ${url}`" v-html="svg" />
      <p class="url">{{ displayUrl }}</p>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { renderSVG } from "uqr";

const dialog = ref<HTMLDialogElement | null>(null);
// La carta esta en la portada del mismo sitio que el panel.
const url = ref("");
const displayUrl = computed(() => url.value.replace(/^https?:\/\//, "").replace(/\/$/, ""));
const svg = computed(() => (url.value ? renderSVG(url.value, { ecc: "M", border: 2 }) : ""));

function open() {
  url.value = `${window.location.origin}/`;
  dialog.value?.showModal();
}
function close() {
  dialog.value?.close();
}

defineExpose({ open, close });
</script>

<style scoped>
.qr-dialog {
  width: min(440px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
}
.qr-dialog:focus { outline: none; }
.qr-dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
.qr-dialog-body { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 14px 20px 22px; }
.qr-dialog-head { align-self: stretch; display: flex; align-items: center; justify-content: space-between; }
.qr-dialog-head h2 { margin: 0; }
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
.hint { margin: 0; align-self: flex-start; }
/* Lo mas grande que quepa: ancho del dialogo y, en horizontal, el alto de la pantalla */
.qr {
  width: min(100%, calc(100dvh - 200px));
  aspect-ratio: 1;
  padding: 8px;
  border-radius: 8px;
  background: #fff;
}
.qr :deep(svg) { display: block; width: 100%; height: 100%; }
.url { margin: 0; font-size: 15px; font-weight: 600; word-break: break-all; text-align: center; }
</style>
