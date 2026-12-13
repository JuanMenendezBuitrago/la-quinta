import type { MenuItem } from "./useMenu";

/**
 * «Va bien con» en la barra superior, en el movil, mientras se toma un pedido: al marcar un
 * producto, sus sugerencias entran deslizandose y apartan el contenido de la barra un momento.
 * «Tomar pedido» pone lo que se muestra (show) y recoge lo que se toca (picked), porque es quien
 * sabe a que ticket va (el nuevo o el del pedido que se esta modificando).
 */
export interface TopbarPairings {
  /** Cambia en cada producto marcado. */
  seq: number;
  forName: string;
  items: MenuItem[];
}

export function useTopbarPairings() {
  const current = useState<TopbarPairings | null>("topbar-pairings", () => null);
  const picked = useState<MenuItem | null>("topbar-pairing-picked", () => null);

  /**
   * Producto marcado: sus sugerencias sustituyen a las que hubiera; sin sugerencias, se cierra.
   * Aparte de esto, solo se van al elegir una o al cerrar (no con el tiempo).
   */
  function show(forName: string, items: MenuItem[]) {
    current.value = items.length ? { seq: (current.value?.seq ?? 0) + 1, forName, items } : null;
  }
  function hide() {
    current.value = null;
  }
  function pick(item: MenuItem) {
    picked.value = item;
    hide();
  }

  return { current, picked, show, hide, pick };
}

/** Celular (no tablet): donde el ticket queda lejos y la barra superior es lo unico siempre a la vista. */
export const PHONE_QUERY = "(max-width: 600px)";
