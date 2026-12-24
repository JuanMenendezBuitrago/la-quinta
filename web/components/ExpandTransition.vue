<template>
  <Transition :css="false" @enter="onEnter" @leave="onLeave" @enter-cancelled="onCancelled" @leave-cancelled="onCancelled">
    <slot />
  </Transition>
</template>

<script setup lang="ts">
/**
 * Despliega y recoge (alto y opacidad) el contenido de un acordeon. Dentro va un solo elemento, con
 * v-if o v-show. Se mide el alto real al empezar, asi que vale para cualquier contenido, y al acabar
 * no queda ningun estilo puesto. Con «reducir movimiento» el cambio es inmediato.
 */
const DURATION = 220;
const running = new WeakMap<Element, Animation>();
/** Alto al que se quedo un elemento interrumpido a medias (v-show): se sigue desde ahi. */
const interruptedAt = new WeakMap<Element, number>();

function run(node: Element, opening: boolean, done: () => void) {
  const el = node as HTMLElement;
  const from = interruptedAt.get(el);
  interruptedAt.delete(el);
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return done();

  // Antes de medir: asi los margenes de dentro cuentan en el alto, como durante la animacion
  el.style.overflow = "hidden";
  const full = el.offsetHeight;
  const s = getComputedStyle(el);
  const open = {
    height: `${full}px`,
    paddingTop: s.paddingTop,
    paddingBottom: s.paddingBottom,
    marginTop: s.marginTop,
    marginBottom: s.marginBottom,
    opacity: s.opacity,
  };
  const closed = { height: "0px", paddingTop: "0px", paddingBottom: "0px", marginTop: "0px", marginBottom: "0px", opacity: "0" };
  const partial = from != null && full > 0 ? { height: `${from}px`, opacity: String(Math.min(1, from / full)) } : null;
  const start = { ...(opening ? closed : open), ...partial };

  const animation = el.animate([start, opening ? open : closed], { duration: DURATION, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" });
  running.set(el, animation);
  animation.onfinish = () => {
    running.delete(el);
    // Primero done(): al cerrar oculta o quita el elemento, y no se ve un instante entero
    done();
    el.style.overflow = "";
  };
}

function onEnter(el: Element, done: () => void) {
  run(el, true, done);
}
function onLeave(el: Element, done: () => void) {
  run(el, false, done);
}
function onCancelled(node: Element) {
  const animation = running.get(node);
  if (!animation) return;
  interruptedAt.set(node, (node as HTMLElement).offsetHeight);
  running.delete(node);
  animation.onfinish = null;
  animation.cancel();
  (node as HTMLElement).style.overflow = "";
}
</script>
