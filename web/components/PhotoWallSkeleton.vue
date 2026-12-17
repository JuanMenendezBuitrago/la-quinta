<template>
  <!-- Muro de fotos todavia vacio: tarjetas de mentira (skeleton) con un aviso encima. Mientras
       carga, el muro sin el aviso, para no decir «aun no hay ninguna» a quien si las tiene. Lo usan
       «Mis fotos de productos» (personal) y «Mis fotos» (cuenta del cliente). -->
  <div class="photo-wall-skeleton" :class="{ loading }" :aria-busy="loading">
    <div class="skeleton-wall" aria-hidden="true">
      <span v-for="(h, i) in HEIGHTS" :key="i" class="skeleton-card">
        <span class="skeleton-photo" :style="{ height: `${h}px` }" />
        <span class="skeleton-line" />
        <span class="skeleton-line short" />
      </span>
    </div>
    <div v-if="!loading" class="skeleton-message">
      <Camera :size="26" :stroke-width="1.6" aria-hidden="true" />
      <strong>{{ title }}</strong>
      <span class="muted"><slot /></span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { Camera } from "lucide-vue-next";

defineProps<{ title: string; loading?: boolean }>();

/** Altos (px) de las fotos de mentira: distintos, para que se lea como un mosaico. */
const HEIGHTS = [170, 120, 200, 140, 180, 110];
</script>

<style scoped>
/* Columnas (el orden da igual), difuminado hacia abajo y el aviso centrado encima. Brillo que
   pasa, salvo con movimiento reducido. */
.photo-wall-skeleton { position: relative; max-height: 300px; overflow: hidden; }
.skeleton-wall {
  columns: 180px;
  column-gap: 12px;
  -webkit-mask-image: linear-gradient(to bottom, #000 30%, transparent);
  mask-image: linear-gradient(to bottom, #000 30%, transparent);
}
.photo-wall-skeleton:not(.loading) .skeleton-wall { opacity: 0.55; }
@media (max-width: 640px) { .skeleton-wall { columns: 2; } }
.skeleton-card { display: flex; flex-direction: column; gap: 8px; break-inside: avoid; margin-bottom: 12px; padding: 8px 8px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.skeleton-photo, .skeleton-line { display: block; border-radius: 8px; background: linear-gradient(100deg, var(--surface-alt) 40%, var(--border-strong) 50%, var(--surface-alt) 60%) 0 0 / 300% 100%; animation: skeleton-shine 1.6s linear infinite; }
.skeleton-line { height: 10px; margin: 0 4px; border-radius: 5px; }
.skeleton-line.short { width: 55%; }
@keyframes skeleton-shine { from { background-position: 100% 0; } to { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton-photo, .skeleton-line { animation: none; } }
.skeleton-message {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 16px;
  text-align: center;
  color: var(--accent);
}
.skeleton-message strong { color: var(--text); font-size: 17px; }
.skeleton-message .muted { max-width: 34ch; font-size: 14px; }
</style>
