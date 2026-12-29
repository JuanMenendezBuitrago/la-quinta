import { normalizeText } from "~/composables/useFuzzySearch";
import type { SupplyUnit } from "~/composables/useInventory";

/**
 * Sugerencias para enlazar un producto de proveedor con un insumo. Solo proponen: gestion las
 * confirma antes de guardar.
 */

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
// Lo que vale cada medida en la unidad base. La libra, la comercial de Colombia (500 g).
const SIZES: Record<SupplyUnit, [names: string, factor: number][]> = {
  g: [["kilogramos?|kilos?|kgs?|k", 1000], ["libras?|lbs?", 500], ["gramos?|grs?|g", 1]],
  ml: [["galon(?:es)?|gal", 3785], ["mililitros?|mls?|cc", 1], ["litros?|lts?|l", 1000]],
  ud: [["docenas?", 12], ["unidades|unidad|unds?|uds?|un|u", 1]],
};

/** "1,5" -> 1.5; "1.000" -> 1000 (miles) salvo en medidas grandes: "1.250 kg" es 1,25. */
function toNumber(text: string, factor: number) {
  if (/^\d+\.\d{3}$/.test(text) && factor === 1) return Number(text.replace(".", ""));
  return Number(text.replace(",", "."));
}

/** Lo que trae una presentacion en la unidad del insumo: "caja 12 x 1 L" -> 12000 ml. Null si no se sabe. */
export function parsePackQty(text: string, unit: SupplyUnit): number | null {
  const t = normalizeText(text).replace(/×|\*/g, "x");
  let size: number | null = null;
  let rest = t;
  for (const [names, factor] of SIZES[unit]) {
    // Con numero ("500 g") o, si es una medida con nombre propio, sin el ("libra", "galon").
    const match = t.match(new RegExp(`${NUM}\\s*(?:${names})(?![a-z0-9])`));
    const alone = !match && factor > 1 ? t.match(new RegExp(`(?<![a-z0-9])(?:${names})(?![a-z0-9])`)) : null;
    const found = match ?? alone;
    if (!found) continue;
    size = (match ? toNumber(match[1], factor) : 1) * factor;
    rest = t.replace(found[0], " ");
    break;
  }
  const times = rest.match(/(?<![a-z0-9])x\s*(\d+)(?![\d.,])/) ?? rest.match(/(?<![\d.,])(\d+)\s*x(?![a-z0-9])/);
  if (size === null) {
    if (unit !== "ud" || !times) return null;
    size = 1;
  }
  const qty = Math.round(size * (times ? Number(times[1]) : 1) * 100) / 100;
  return qty > 0 ? qty : null;
}

const IGNORED = new Set(["de", "del", "la", "el", "en", "con", "para", "por", "x", "y", "a"]);
/** Palabras con peso, en singular aproximado ("vasos" ~ "vaso"). */
const words = (text: string) =>
  new Set(
    normalizeText(text)
      .split(/[^a-z0-9ñ]+/)
      .filter((w) => w && !IGNORED.has(w))
      .map((w) => (w.length > 3 ? w.replace(/s$/, "") : w))
  );

/**
 * El insumo que parece ser un producto: todas las palabras de un nombre estan en el otro. Null si no
 * hay ninguno o si dos encajan igual ("Leche" con "Leche entera" y "Leche deslactosada").
 */
export function suggestSupply<T extends { name: string }>(product: string, supplies: T[]): T | null {
  const wanted = words(product);
  if (!wanted.size) return null;
  let best: T | null = null;
  let bestScore = 0;
  let tie = false;
  for (const supply of supplies) {
    const name = words(supply.name);
    const shared = [...wanted].filter((w) => name.has(w)).length;
    if (!shared || shared < Math.min(wanted.size, name.size)) continue;
    const score = shared / Math.max(wanted.size, name.size);
    if (score > bestScore) [best, bestScore, tie] = [supply, score, false];
    else if (score === bestScore) tie = true;
  }
  return tie ? null : best;
}
