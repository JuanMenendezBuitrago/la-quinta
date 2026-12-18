/**
 * Barras fijas abajo (bottom: 0) pegadas al borde visible de verdad.
 *
 * En Chrome para Android, al hacer scroll aparece la barra de herramientas inferior del navegador y
 * sube las barras fijas; al esconderse, a veces Chrome no las vuelve a bajar y queda un hueco
 * debajo. Aqui se compara el borde inferior de un elemento fijo de prueba (bottom: 0, alto 0) con
 * el borde inferior del visual viewport. Si queda hueco, se publica en --viewport-bottom-gap y las
 * barras fijas lo usan en un translateY. Solo se corrige hacia abajo: con el teclado abierto, el
 * visual viewport es mas bajo y no hay que tocar nada.
 */
export default defineNuxtPlugin(() => {
  const vv = window.visualViewport;
  if (!vv) return;

  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:fixed;left:0;bottom:0;width:0;height:0;pointer-events:none;visibility:hidden";
  document.body.appendChild(probe);

  const root = document.documentElement;
  let gap = 0;
  let frame = 0;

  function measure() {
    frame = 0;
    const visibleBottom = vv!.offsetTop + vv!.height;
    const next = Math.max(0, Math.round(visibleBottom - probe.getBoundingClientRect().bottom));
    if (next === gap) return;
    gap = next;
    if (gap > 0) root.style.setProperty("--viewport-bottom-gap", `${gap}px`);
    else root.style.removeProperty("--viewport-bottom-gap");
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(measure);
  }

  vv.addEventListener("resize", schedule);
  vv.addEventListener("scroll", schedule);
  window.addEventListener("scroll", schedule, { passive: true });
  window.addEventListener("resize", schedule);
  // Al terminar el gesto el navegador termina de esconder su barra: medir otra vez un poco despues
  window.addEventListener("touchend", () => setTimeout(schedule, 350), { passive: true });
  schedule();
});
