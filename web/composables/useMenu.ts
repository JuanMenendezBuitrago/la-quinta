import { gql } from "graphql-tag";
import type { Ref } from "vue";
import type { CartLine, CartLineOption } from "./useCart";
import type { TileSize } from "~/utils/bento";

// Compartida por la carta publica y "Tomar pedido" del panel de personal: los dos muestran
// exactamente los mismos productos (lo oculto o agotado lo esta en ambos sitios).
export const MENU_QUERY = gql`
  query Menu {
    menu {
      id
      name
      items {
        id
        name
        description
        priceCents
        offerPriceCents
        offerName
        offerEndsAt
        featured
        tileSize
        allergens
        imageUrl
        extraImageUrls
        tileVideo { url posterUrl }
        hasRealPhoto
        isCombo
        pairingIds
        comboItems {
          label
          quantity
          products {
            id
            name
          }
        }
        coffee {
          id
          name
          description
          origin
          variety
          process {
            name
          }
          altitudeMasl
          roastLevel
          tastingNotes
        }
        modifiers {
          defaultOptionId
          comboPartName
          showIfOptionIds
          group {
            id
            name
            minSelect
            maxSelect
            options {
              id
              name
              priceDeltaCents
            }
          }
        }
      }
    }
    menuPricesChangeAt
    menuOffers {
      name
      runningNow
      endsAt
      nextStartAt
      weekdays
      from
      to
      startDate
      endDate
    }
  }
`;

/** Oferta anunciada en la carta: en marcha o con proximo inicio en los proximos 7 dias. */
export interface MenuOffer {
  name: string;
  runningNow: boolean;
  endsAt: string | null;
  nextStartAt: string | null;
  weekdays: number[];
  from: string;
  to: string;
  startDate: string | null;
  endDate: string | null;
}

export interface ModifierOption {
  id: string;
  name: string;
  priceDeltaCents: number;
}

/** Personalizacion de un producto (p. ej. Leche), con la opcion que lleva si no se pide otra. */
export interface MenuItemModifier {
  defaultOptionId: string | null;
  /** Combo: parte de la que viene ("Cappuccino"); null si es del propio producto. */
  comboPartName: string | null;
  /** Combo: solo se pide si esta elegida una de estas opciones (su parte a elegir). Vacio: siempre. */
  showIfOptionIds: string[];
  group: { id: string; name: string; minSelect: number; maxSelect: number; options: ModifierOption[] };
}

export interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  /** Precio base con la oferta por franja en marcha (null: sin oferta). Los suplementos no cambian. */
  offerPriceCents: number | null;
  offerName: string | null;
  offerEndsAt: string | null;
  /** Destacado: el primero de su categoria (lo ordena la API), con «Recomendado» en la carta. */
  featured: boolean;
  /** Lo que ocupa su casilla en la carta publica. */
  tileSize: TileSize;
  allergens: string[];
  imageUrl: string | null;
  /** Mas fotos del producto, ademas de la principal: salen en su ficha. */
  extraImageUrls: string[];
  /** Video en movimiento de su casilla de la carta, con su fotograma. */
  tileVideo: { url: string; posterUrl: string } | null;
  /** Tiene una foto de verdad (no una de las generadas con IA, ni ninguna). */
  hasRealPhoto: boolean;
  /** Combo de precio cerrado: lleva otros productos (fijos o uno a elegir de cada parte). */
  isCombo: boolean;
  comboItems: ComboSlot[];
  modifiers: MenuItemModifier[];
  /** «Va bien con»: productos que se sugieren al pedir este, en orden de preferencia. */
  pairingIds: string[];
  /** Ficha del cafe si el producto es una bolsa de cafe en grano. */
  coffee: CoffeeDetails | null;
}

export interface ComboSlot {
  /** Nombre de la eleccion ("Café"); null en las fijas. */
  label: string | null;
  quantity: number;
  products: { id: string; name: string }[];
}

/** Lo que lleva un combo, en una linea: "Tostadas + Café (Americano Sencillo / Capuccino)". */
export function comboSummary(slots: ComboSlot[]) {
  return slots
    .map((s) => {
      const what = s.products.length > 1 ? `${s.label ?? "A elegir"} (${s.products.map((p) => p.name).join(" / ")})` : s.products[0]?.name ?? "";
      return `${s.quantity > 1 ? `${s.quantity}× ` : ""}${what}`;
    })
    .join(" + ");
}

export interface CoffeeDetails {
  id: string;
  name: string;
  description: string | null;
  origin: string | null;
  variety: string | null;
  process: { name: string } | null;
  altitudeMasl: number | null;
  roastLevel: string | null;
  tastingNotes: string[];
}

export interface MenuCategory {
  id: string;
  name: string;
  items: MenuItem[];
}

/**
 * «Va bien con» de lo que lleva el pedido: los de lo ultimo añadido primero, sin los que ya lleva
 * y sin los que no estan en la carta (ocultos o agotados). Primero los de categorias que el pedido
 * aun no tiene (a dos cafes con torta no se les sugiere otra torta antes que algo salado).
 * `lines` puede ser el carrito o el ticket de «Tomar pedido».
 */
export function pairingSuggestions(menu: MenuCategory[], lines: { menuItemId: string }[], max = 3): MenuItem[] {
  const categoryOf = new Map<string, string>();
  const byId = new Map<string, MenuItem>();
  for (const c of menu) for (const i of c.items) (categoryOf.set(i.id, c.id), byId.set(i.id, i));
  const inCart = new Set(lines.map((l) => l.menuItemId));
  const cartCategories = new Set(lines.map((l) => categoryOf.get(l.menuItemId)));
  const seen = new Set<string>();
  const candidates: MenuItem[] = [];
  for (const line of [...lines].reverse()) {
    for (const item of pairingsOf(byId, line.menuItemId)) {
      if (inCart.has(item.id) || seen.has(item.id)) continue;
      seen.add(item.id);
      candidates.push(item);
    }
  }
  const fresh = (i: MenuItem) => (cartCategories.has(categoryOf.get(i.id)) ? 1 : 0);
  return candidates.sort((a, b) => fresh(a) - fresh(b)).slice(0, max);
}

/**
 * «Va bien con» de un producto, en el orden de Carta: solo los que estan en la carta y sin lo que
 * ya se pide como opcion suya (la Chantilly del Frappe). No mira el pedido: en una mesa, el
 * segundo que pide un Capuccino puede querer el mismo Palito de Queso que el primero.
 */
function pairingsOf(byId: Map<string, MenuItem>, itemId: string): MenuItem[] {
  const item = byId.get(itemId);
  if (!item) return [];
  const asOption = new Set(item.modifiers.flatMap((m) => m.group.options.map((o) => o.name.trim().toLowerCase())));
  return item.pairingIds
    .map((id) => byId.get(id))
    .filter((p): p is MenuItem => !!p && !asOption.has(p.name.trim().toLowerCase()));
}

/** Lo que va con el producto que se acaba de marcar (barra superior del celular en Tomar pedido). */
export function itemPairings(menu: MenuCategory[], itemId: string, max = 3): MenuItem[] {
  return pairingsOf(new Map(menu.flatMap((c) => c.items).map((i) => [i.id, i])), itemId).slice(0, max);
}

/** Opcion de un grupo como la guarda el carrito (isDefault: la que lleva el producto sin pedirla). */
export function cartOption(m: MenuItemModifier, optionId: string): CartLineOption | null {
  const o = m.group.options.find((x) => x.id === optionId);
  return o
    ? { id: o.id, groupId: m.group.id, name: o.name, priceDeltaCents: o.priceDeltaCents, isDefault: o.id === m.defaultOptionId }
    : null;
}

/**
 * El producto tal como viene: sus opciones por defecto. Si alguna esta agotada (la carta solo
 * trae las disponibles), ese grupo queda sin elegir y el carrito o el ticket piden escoger otra.
 */
export function defaultCartOptions(item: { modifiers?: MenuItemModifier[] }): CartLineOption[] {
  return syncComboOptions(item.modifiers, null, []);
}

/** Titulo de una personalizacion: en un combo, con la parte a la que va ("Leche · Cappuccino"). */
export function modifierLabel(m: MenuItemModifier) {
  return m.comboPartName ? `${m.group.name} · ${m.comboPartName}` : m.group.name;
}

/**
 * Las que se piden con esas opciones: en un combo, las de una parte a elegir solo si esta elegida
 * (la Leche, con Cappuccino y no con Americano). Las demas, siempre.
 */
export function activeModifiers(modifiers: MenuItemModifier[] | undefined, options: CartLineOption[]) {
  return (modifiers ?? []).filter(
    (m) => !m.showIfOptionIds?.length || options.some((o) => m.showIfOptionIds.includes(o.id))
  );
}

/**
 * Tras cambiar una opcion (`before` -> `after`): quita las de personalizaciones que dejan de
 * pedirse y pone la de por defecto en las que empiezan a pedirse (de Americano a Cappuccino
 * aparece la Leche, con la normal). Las que ya se pedian se respetan (tambien "Ninguna").
 * `before` null: nada se pedia aun (producto recien elegido).
 */
export function syncComboOptions(
  modifiers: MenuItemModifier[] | undefined,
  before: CartLineOption[] | null,
  after: CartLineOption[]
): CartLineOption[] {
  const seen = new Set(before ? activeModifiers(modifiers, before).map((m) => m.group.id) : []);
  let current = after;
  // Varias vueltas por si una opcion puesta por defecto activa otra personalizacion.
  for (let round = 0; round < 3; round++) {
    const active = activeModifiers(modifiers, current);
    const activeGroups = new Set(active.map((m) => m.group.id));
    const kept = current.filter((o) => activeGroups.has(o.groupId));
    const added = active.flatMap((m) => {
      if (seen.has(m.group.id) || kept.some((o) => o.groupId === m.group.id)) return [];
      const option = m.defaultOptionId ? cartOption(m, m.defaultOptionId) : null;
      return option ? [option] : [];
    });
    active.forEach((m) => seen.add(m.group.id));
    if (kept.length === current.length && !added.length) return current;
    current = [...kept, ...added];
  }
  return current;
}

/** Grupos obligatorios (de los que se piden) sin opcion elegida en esas opciones. */
export function missingModifiers(modifiers: MenuItemModifier[] | undefined, options: CartLineOption[]) {
  return activeModifiers(modifiers, options).filter((m) => m.group.minSelect >= 1 && !options.some((o) => o.groupId === m.group.id));
}

/** Nivel de tueste del cafe en grano, para mostrarlo. */
export const ROAST_LABELS: Record<string, string> = { CLARO: "Claro", MEDIO: "Medio", OSCURO: "Oscuro" };

/** Tamano de un cafe en grano dentro de su entrada de la carta. */
export interface MenuSize {
  menuItemId: string;
  name: string; // "Cafe Huila 250 g": lo que se pide y sale en el carrito
  label: string; // "250 g"
  priceCents: number;
}

/** Producto de la carta tal como se muestra: con varios tamanos (sizes), es un cafe en grano. */
export type MenuEntry = MenuItem & { sizes?: MenuSize[] };

function formatCop(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}

/**
 * Productos de una categoria para la carta publica: los tamanos de un mismo cafe en grano
 * ("Cafe Huila 250 g", "Cafe Huila 500 g") se juntan en una entrada ("Cafe Huila", desde el
 * precio menor) cuya descripcion lista las presentaciones. Con un solo tamano a la venta, el
 * producto sale tal cual.
 */
export function menuEntries(items: MenuItem[]): MenuEntry[] {
  const byCoffee = new Map<string, MenuItem[]>();
  for (const item of items) {
    if (item.coffee) byCoffee.set(item.coffee.id, [...(byCoffee.get(item.coffee.id) ?? []), item]);
  }
  const entries: MenuEntry[] = [];
  const done = new Set<string>();
  for (const item of items) {
    const group = item.coffee ? byCoffee.get(item.coffee.id)! : [item];
    if (group.length === 1) {
      entries.push(item);
      continue;
    }
    const coffee = item.coffee!;
    if (done.has(coffee.id)) continue;
    done.add(coffee.id);
    // Los productos se llaman "Cafe <nombre> <tamano>" (api/src/modules/coffee/sync.ts).
    const prefix = `Café ${coffee.name} `;
    const sizes = group
      .map((i) => ({
        menuItemId: i.id,
        name: i.name,
        label: i.name.startsWith(prefix) ? i.name.slice(prefix.length) : i.name,
        priceCents: priceNow(i),
      }))
      .sort((a, b) => a.priceCents - b.priceCents);
    const presentations = `Presentaciones: ${sizes.map((s) => `${s.label} (${formatCop(s.priceCents)})`).join(", ")}.`;
    entries.push({
      ...item,
      id: `coffee:${coffee.id}`,
      name: `Café ${coffee.name}`,
      priceCents: sizes[0].priceCents,
      offerPriceCents: null,
      offerName: null,
      offerEndsAt: null,
      description: coffee.description ? `${presentations} ${coffee.description}` : presentations,
      imageUrl: group.find((i) => i.imageUrl)?.imageUrl ?? null,
      extraImageUrls: [...new Set(group.flatMap((i) => i.extraImageUrls))],
      hasRealPhoto: group.some((i) => i.hasRealPhoto),
      tileVideo: group.find((i) => i.tileVideo)?.tileVideo ?? null,
      featured: group.some((i) => i.featured),
      tileSize: group.find((i) => i.tileSize !== "NORMAL")?.tileSize ?? "NORMAL",
      modifiers: [],
      sizes,
    });
  }
  return entries;
}

/** Precio base de un producto ahora: el de la oferta en marcha o, si no hay, el normal. */
export function priceNow(item: { priceCents: number; offerPriceCents?: number | null }) {
  return item.offerPriceCents ?? item.priceCents;
}

/**
 * Ofertas por franja en una pantalla con la carta: vuelve a pedirla cuando empieza o acaba una
 * oferta (menuPricesChangeAt) y, si se da `lines`, pone el carrito a los precios de ese momento
 * (`skip`: no tocarlo, p. ej. al modificar un pedido, que conserva los precios de sus lineas).
 */
export function useMenuPrices(
  result: Ref<{ menu: MenuCategory[]; menuPricesChangeAt?: string | null } | undefined>,
  refetch: () => unknown,
  lines?: Ref<CartLine[]>,
  skip?: () => boolean
) {
  if (!import.meta.client) return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  watch(
    () => result.value?.menuPricesChangeAt,
    (at) => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (!at) return;
      // Un segundo de margen para pedirla ya con la oferta empezada o acabada. setTimeout no admite
      // mas de ~24 dias; para entonces la pagina se habra recargado.
      const wait = Math.min(Math.max(new Date(at).getTime() - Date.now() + 1000, 1000), 2_000_000_000);
      timer = setTimeout(() => refetch(), wait);
    },
    { immediate: true }
  );
  onBeforeUnmount(() => timer && clearTimeout(timer));

  if (!lines) return;
  watch(
    () => result.value?.menu,
    (menu) => {
      if (!menu || skip?.()) return;
      const byId = new Map(menu.flatMap((c) => c.items).map((i) => [i.id, i]));
      for (const line of lines.value) {
        const item = byId.get(line.menuItemId);
        if (!item || priceNow(item) === line.basePriceCents) continue;
        line.basePriceCents = priceNow(item);
        line.priceCents = line.basePriceCents + line.options.reduce((sum, o) => sum + o.priceDeltaCents, 0);
      }
    },
    { immediate: true }
  );
}

/**
 * Precio abreviado para la carta, sin "$": 5.500 -> "5,5k", 12.000 -> "12k", 500 -> "500".
 * Los totales y lo que se cobra (carrito, pedidos) siguen con el precio completo.
 */
export function shortPrice(pesos: number) {
  const abs = Math.abs(pesos);
  const [value, unit] = abs >= 1_000_000 ? [pesos / 1_000_000, "M"] : abs >= 1000 ? [pesos / 1000, "k"] : [pesos, ""];
  return `${value.toLocaleString("es-CO", { maximumFractionDigits: 2 })}${unit}`;
}
