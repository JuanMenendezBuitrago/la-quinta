/**
 * Mosaico tipo masonry con display: grid. A diferencia de `columns`, las piezas van por filas (la
 * primera arriba a la izquierda, la segunda a su derecha...), cada una con su alto real.
 *
 * El contenedor lleva `grid-auto-rows: <MASONRY_ROW>px` y `row-gap: 0`. Aqui se coloca cada hijo,
 * en orden, en la columna que va mas corta (como un masonry de verdad: la colocacion automatica del
 * grid no vuelve atras y dejaba huecos), ocupando las filas que pide su alto mas el hueco entre
 * piezas. Se recoloca todo al cambiar de tamaño alguna pieza (fotos que terminan de cargar,
 * confirmaciones que se abren), el ancho (cambia el numero de columnas) y al añadir o quitar piezas.
 * Si el navegador ya sabe hacer masonry (`grid-template-rows: masonry`), no hace nada.
 */
export const MASONRY_ROW = 4;

export function useMasonry(container: Ref<HTMLElement | null>, gap = 12) {
  if (import.meta.server) return;
  let resize: ResizeObserver | null = null;
  let mutations: MutationObserver | null = null;
  let frame = 0;

  function layout() {
    frame = 0;
    const root = container.value;
    if (!root) return;
    const columns = getComputedStyle(root).gridTemplateColumns.split(" ").filter(Boolean).length || 1;
    const heights = new Array<number>(columns).fill(0); // filas ocupadas en cada columna
    for (const item of Array.from(root.children) as HTMLElement[]) {
      const rows = Math.max(1, Math.ceil((item.getBoundingClientRect().height + gap) / MASONRY_ROW));
      const col = heights.indexOf(Math.min(...heights));
      item.style.gridColumn = String(col + 1);
      item.style.gridRow = `${heights[col] + 1} / span ${rows}`;
      heights[col] += rows;
    }
  }
  // Una sola vez por fotograma, aunque cambien muchas piezas a la vez.
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(layout);
  };

  function observeAll(root: HTMLElement) {
    resize!.observe(root);
    for (const child of Array.from(root.children)) resize!.observe(child);
    schedule();
  }

  onMounted(() => {
    if (CSS.supports("grid-template-rows", "masonry")) return;
    resize = new ResizeObserver(schedule);
    mutations = new MutationObserver(() => container.value && observeAll(container.value));
    watch(
      container,
      (root, _, onCleanup) => {
        if (!root) return;
        observeAll(root);
        mutations!.observe(root, { childList: true });
        onCleanup(() => mutations?.disconnect());
      },
      { immediate: true }
    );
  });

  onBeforeUnmount(() => {
    if (frame) cancelAnimationFrame(frame);
    resize?.disconnect();
    mutations?.disconnect();
  });
}
