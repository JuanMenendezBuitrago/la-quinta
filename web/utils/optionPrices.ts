import type { MenuItemModifier, ModifierOption } from "~/composables/useMenu";

/** Lo que hace falta de un producto de la carta para saber que cuestan sus opciones. */
interface ItemWithOptions {
  priceCents: number;
  offerPriceCents?: number | null;
  isCombo?: boolean;
  modifiers?: MenuItemModifier[];
}

/** Opcion con lo que se enseña: el precio final del producto con ella, o lo que suma. */
export interface OptionPrice {
  id: string;
  name: string;
  cents: number;
  /** true: `cents` es un suplemento ("+2k"); false: el precio final. */
  isExtra: boolean;
}

const basePrice = (item: ItemWithOptions) => item.offerPriceCents ?? item.priceCents;

/** "No", "Sin chantilly", "Ninguna": no es una opcion con precio, sino no añadir nada. */
const isNone = (o: ModifierOption) => /^(no|sin|ningun[oa]?)(\s|$)/i.test(o.name.trim());

/**
 * Se elige una entre varias (agua o leche): cada opcion es una version del producto, con su precio. Si se
 * puede no pedir nada y todas suman (chantilly, vaso michelado), son añadidos.
 */
const isVariant = (m: MenuItemModifier) =>
  m.group.maxSelect === 1 &&
  !m.group.options.some(isNone) &&
  (m.group.minSelect >= 1 || m.group.options.some((o) => o.priceDeltaCents === 0));
const hasPaidOptions = (m: MenuItemModifier) => m.group.options.some((o) => o.priceDeltaCents > 0);

/** La que lleva el producto, la primera; el resto, de menos a mas precio. Sin las de "No". */
function sortedOptions(m: MenuItemModifier) {
  const rank = (o: ModifierOption) => (o.id === m.defaultOptionId ? -1 : o.priceDeltaCents);
  return m.group.options.filter((o) => !isNone(o)).sort((a, b) => rank(a) - rank(b));
}

/** El grupo que se enseña en la casilla en lugar del precio ("Agua 10k · Leche 13k"): uno de dos opciones. */
function tileVariantGroup(item: ItemWithOptions) {
  if (item.isCombo) return undefined;
  return item.modifiers?.find((m) => isVariant(m) && m.group.options.length === 2 && hasPaidOptions(m));
}

export function tileVariants(item: ItemWithOptions): OptionPrice[] {
  const group = tileVariantGroup(item);
  if (!group) return [];
  return sortedOptions(group).map((o) => ({ id: o.id, name: o.name, cents: basePrice(item) + o.priceDeltaCents, isExtra: false }));
}

/** "Leche almendra", "Leche avena" -> "Leche almendra / avena". */
function joinNames(names: string[]) {
  const [first, ...rest] = names;
  const word = first.split(" ")[0];
  const shared = rest.length > 0 && names.every((n) => n.startsWith(`${word} `));
  return [first, ...rest.map((n) => (shared ? n.slice(word.length + 1) : n))].join(" / ");
}

/**
 * Las demas opciones con recargo, para la linea pequeña de la casilla: juntas las del mismo grupo que
 * suman lo mismo ("Leche almendra / avena" +5k). Las que no cambian el precio no salen. En los combos,
 * nada: sus opciones son de cada parte y se ven en la ficha.
 */
export function tileExtras(item: ItemWithOptions): { name: string; cents: number }[] {
  if (item.isCombo) return [];
  const shown = tileVariantGroup(item);
  return (item.modifiers ?? [])
    .filter((m) => m !== shown)
    .flatMap((m) => {
      const byPrice = new Map<number, string[]>();
      for (const o of sortedOptions(m)) {
        if (o.priceDeltaCents > 0) byPrice.set(o.priceDeltaCents, [...(byPrice.get(o.priceDeltaCents) ?? []), o.name]);
      }
      return [...byPrice].sort(([a], [b]) => a - b).map(([cents, names]) => ({ name: joinNames(names), cents }));
    });
}

/**
 * Todas las opciones de un grupo, para consultarlas en la ficha. En los combos se enseña siempre el
 * suplemento: el precio final depende de lo que se elija en las demas partes.
 */
export function groupPrices(item: ItemWithOptions, m: MenuItemModifier): OptionPrice[] {
  const isExtra = !!item.isCombo || !isVariant(m);
  return sortedOptions(m).map((o) => ({
    id: o.id,
    name: o.name,
    cents: isExtra ? o.priceDeltaCents : basePrice(item) + o.priceDeltaCents,
    isExtra,
  }));
}
