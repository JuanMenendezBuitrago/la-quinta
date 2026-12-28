<template>
  <!-- Nieve suave en cada diapositiva del carrusel, por detras del texto. Cada copo va en una columna tan alta como el hueco, que baja
       su propia altura: asi vale para cualquier tamaño, solo con transform. No recibe toques. -->
  <div class="snow" aria-hidden="true">
    <span v-for="(f, i) in FLAKES" :key="i" class="fall" :style="{ left: `${f.x}%`, animationDuration: `${f.time}s`, animationDelay: `${-f.delay}s` }">
      <span class="flake" :style="{ width: `${f.size}px`, height: `${f.size}px`, opacity: f.opacity, animationDuration: `${f.sway}s` }" />
    </span>
  </div>
</template>

<script setup lang="ts">
// Repartidos a lo ancho con algo de azar; los grandes caen antes, como si estuvieran mas cerca.
const COUNT = 22;
const FLAKES = Array.from({ length: COUNT }, (_, i) => {
  const near = Math.random();
  const time = 15 - near * 7;
  return {
    x: ((i + Math.random()) / COUNT) * 98,
    size: 2.5 + near * 3.5,
    opacity: 0.45 + near * 0.4,
    time,
    delay: Math.random() * time,
    sway: 3 + Math.random() * 3,
  };
});
</script>

<style scoped>
.snow {
  position: absolute;
  inset: 0;
  z-index: -1;
  overflow: hidden;
  pointer-events: none;
  /* Los copos aparecen y se deshacen poco a poco, sin corte en los bordes */
  -webkit-mask-image: linear-gradient(transparent, #000 15%, #000 80%, transparent);
  mask-image: linear-gradient(transparent, #000 15%, #000 80%, transparent);
}
.fall { position: absolute; top: 0; height: 100%; animation: fall linear infinite; }
.flake {
  display: block;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 3px rgba(0, 0, 0, 0.25);
  animation: sway ease-in-out infinite alternate;
}
@keyframes fall {
  from { transform: translateY(-5%); }
  to { transform: translateY(100%); }
}
@keyframes sway {
  from { transform: translateX(-8px); }
  to { transform: translateX(8px); }
}
@media (prefers-reduced-motion: reduce) {
  .snow { display: none; }
}
</style>
