<template>
  <!-- Guirnalda de luces en el borde de arriba de la cabecera: cabe en su margen, asi que no quita
       sitio ni tapa el logotipo. El cable y las bombillas apagadas van fijos; encima, una capa por
       color que solo cambia de opacidad (no obliga a repintar). -->
  <div class="lights" aria-hidden="true">
    <span class="wire" :style="{ backgroundImage: wire }" />
    <span
      v-for="(bulb, i) in BULBS"
      :key="bulb.x"
      class="glow"
      :style="{ backgroundImage: glow(bulb), animationDelay: `${-i * 0.8}s` }"
    />
  </div>
</template>

<script setup lang="ts">
// Un tramo de cable (120 x 20) que se repite a lo ancho, con cuatro bombillas colgando de la curva.
const BULBS = [
  { x: 15, y: 3.6, color: "#ff6b57" },
  { x: 45, y: 6.6, color: "#ffd166" },
  { x: 75, y: 6.6, color: "#6cc3c0" },
  { x: 105, y: 3.6, color: "#8fd46a" },
];
type Bulb = (typeof BULBS)[number];

const svg = (body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="120" height="20">${body}</svg>`)}")`;
const shape = (b: Bulb, opacity: number) =>
  `<ellipse cx="${b.x}" cy="${b.y + 5}" rx="2.5" ry="3.5" fill="${b.color}" fill-opacity="${opacity}"/>`;

const wire = svg(
  `<path d="M0 1Q60 13 120 1" fill="none" stroke="#6f7f5c" stroke-width="1.2"/>` +
    BULBS.map((b) => `<rect x="${b.x - 1.3}" y="${b.y - 0.4}" width="2.6" height="2.6" rx=".6" fill="#6f7f5c"/>${shape(b, 0.35)}`).join("")
);
const glow = (b: Bulb) =>
  svg(
    `<radialGradient id="g"><stop offset="0" stop-color="${b.color}" stop-opacity=".6"/><stop offset="1" stop-color="${b.color}" stop-opacity="0"/></radialGradient>` +
      `<circle cx="${b.x}" cy="${b.y + 5}" r="9" fill="url(#g)"/>${shape(b, 1)}`
  );
</script>

<style scoped>
.lights { position: absolute; inset: 0 0 auto; height: 20px; pointer-events: none; }
.wire, .glow { position: absolute; inset: 0; background-repeat: repeat-x; background-position: top center; }
.glow { animation: twinkle 3.2s ease-in-out infinite; }
@keyframes twinkle {
  0%, 45%, 100% { opacity: 1; }
  70% { opacity: 0.1; }
}
/* Sin movimiento: todas encendidas */
@media (prefers-reduced-motion: reduce) {
  .glow { animation: none; }
}
</style>
