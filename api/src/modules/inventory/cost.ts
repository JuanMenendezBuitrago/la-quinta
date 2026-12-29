import { Types } from "mongoose";
import { ComboSlotDoc } from "../menu/model";
import { withOptionSwaps } from "./listeners";
import { PreparationDoc, RecipeLineDoc, SupplyDoc } from "./model";

/**
 * Coste de materia prima (food cost) a partir del precio de referencia de cada insumo. Sin mano
 * de obra ni gastos fijos. Todo se calcula al momento con las recetas actuales: no se guarda nada.
 */

type SupplyPrice = Pick<SupplyDoc, "_id" | "name" | "packQty" | "packPriceCents">;
type PreparationRecipe = Pick<PreparationDoc, "supplyId" | "yieldQty" | "lines">;

export interface UnitCost {
  /** COP por unidad base (g, ml o ud); null si no se puede calcular. */
  cost: number | null;
  /** Insumos sin precio que hacen que no se pueda (o que el de una elaboracion se quede corto). */
  missing: string[];
}

const DELETED_SUPPLY = "un insumo que ya no existe";

export function supplyUnitPrice(supply: Pick<SupplyDoc, "packQty" | "packPriceCents">) {
  if (supply.packQty == null || supply.packPriceCents == null || supply.packQty <= 0) return null;
  return supply.packPriceCents / supply.packQty;
}

/**
 * Coste por unidad base de cada insumo. Uno comprado: precio del paquete / cantidad. Una
 * elaboracion: lo que cuestan sus ingredientes por tanda / lo que sale de la tanda (si le falta
 * algun precio, se usa el suyo propio si lo tiene).
 */
export function buildCostIndex(supplies: SupplyPrice[], preparations: PreparationRecipe[]) {
  const byId = new Map(supplies.map((s) => [s._id.toString(), s]));
  const prepById = new Map(preparations.map((p) => [p.supplyId.toString(), p]));
  const index = new Map<string, UnitCost>();

  const resolve = (id: string, visiting: Set<string>): UnitCost => {
    const cached = index.get(id);
    if (cached) return cached;
    const supply = byId.get(id);
    // Borrado (o no encontrado): sin precio, que se vea en vez de costar 0 sin avisar.
    if (!supply) return { cost: null, missing: [DELETED_SUPPLY] };
    const own = supplyUnitPrice(supply);
    const prep = prepById.get(id);
    let result: UnitCost = own != null ? { cost: own, missing: [] } : { cost: null, missing: [supply.name] };
    if (prep && prep.lines.length && prep.yieldQty > 0 && !visiting.has(id)) {
      visiting.add(id);
      let total = 0;
      const missing = new Set<string>();
      for (const line of prep.lines) {
        const ing = resolve(line.supplyId.toString(), visiting);
        if (ing.cost == null) ing.missing.forEach((m) => missing.add(m));
        else total += ing.cost * line.qty;
      }
      visiting.delete(id);
      if (!missing.size) result = { cost: total / prep.yieldQty, missing: [] };
      else if (own == null) result = { cost: null, missing: [...missing] };
    }
    index.set(id, result);
    return result;
  };

  for (const s of supplies) resolve(s._id.toString(), new Set());
  return index;
}

export interface RecipeCost {
  /** Lo que cuestan las lineas con precio (si falta alguno, se queda corto). */
  cents: number;
  /** Extra de las lineas solo para llevar (vasos, tapas...). */
  takeawayCents: number;
  missing: string[];
}

export function recipeCost(lines: Pick<RecipeLineDoc, "supplyId" | "qty" | "onlyTakeaway">[], index: Map<string, UnitCost>): RecipeCost {
  let cents = 0;
  let takeawayCents = 0;
  const missing = new Set<string>();
  for (const line of lines) {
    const unit = index.get(line.supplyId.toString()) ?? { cost: null, missing: [DELETED_SUPPLY] };
    if (unit.cost == null) {
      unit.missing.forEach((m) => missing.add(m));
      continue;
    }
    if (line.onlyTakeaway) takeawayCents += unit.cost * line.qty;
    else cents += unit.cost * line.qty;
  }
  return { cents, takeawayCents, missing: [...missing] };
}

/** Personalizacion de un producto para costearla: sus opciones con el suplemento que cobran. */
export interface CostModifier {
  name: string;
  defaultOptionId: string | null;
  minSelect: number;
  options: { id: string; name: string; priceDeltaCents: number }[];
}

/** `cents`: con la opcion que peor deja el margen en cada personalizacion (coste menos suplemento). */
export interface ProductCostResult extends RecipeCost {
  /** Con la opcion mas barata de cada una (coste real, sin tener en cuenta suplementos). */
  minCents: number;
  /** Solo la receta, sin personalizaciones. */
  recipeCents: number;
  scenarios: CostScenario[];
}

/**
 * Coste de una forma concreta de pedir el producto, menos los suplementos que cobra: la normal
 * (option null) y cambiando una sola opcion. Para ver a cuales afecta que cambie un insumo.
 */
export interface CostScenario {
  option: string | null;
  cents: number;
}

/**
 * Coste de un producto con sus personalizaciones, como las descuenta el inventario (withOptionSwaps):
 * la receta lleva lo fijo y cada opcion sustituye a la de por defecto o añade su cantidad (la de por
 * defecto tambien, si no esta en la receta: tostada = pan + queso crema + mermelada). Para cada
 * personalizacion, `cents` suma la opcion que peor deja el margen (lo que sube el coste menos el
 * suplemento que se cobra: lo prudente, como en los combos) y `minCents` la mas barata de hacer. Cada
 * personalizacion se cuenta por separado: dos sobre el mismo insumo no se combinan.
 */
export function productCost(
  lines: Pick<RecipeLineDoc, "supplyId" | "qty" | "onlyTakeaway">[],
  modifiers: CostModifier[],
  optionSupply: Map<string, { supplyId: string; qty: number | null }>,
  index: Map<string, UnitCost>
): ProductCostResult {
  const base = recipeCost(lines, index);
  let max = base.cents;
  let min = base.cents;
  const missing = new Set(base.missing);
  let normal = base.cents;
  const changes: CostScenario[] = []; // cents: lo que cambia respecto a la normal
  for (const m of modifiers) {
    const variants = m.options.map((o) => {
      const swapped = withOptionSwaps(lines as RecipeLineDoc[], [{ fromOptionId: m.defaultOptionId, toOptionId: o.id }], optionSupply);
      const cost = recipeCost(swapped, index);
      const delta = cost.cents - base.cents;
      return { name: o.name, delta, net: delta - o.priceDeltaCents, missing: cost.missing, isDefault: o.id === m.defaultOptionId };
    });
    // Opcional: tambien se puede pedir sin ninguna (no cambia la receta).
    if (m.minSelect === 0) variants.push({ name: `sin ${m.name}`, delta: 0, net: 0, missing: [], isDefault: !m.defaultOptionId });
    if (!variants.length) continue;
    const usual = variants.find((v) => v.isDefault)?.net ?? 0;
    normal += usual;
    for (const v of variants) if (!v.isDefault) changes.push({ option: v.name, cents: v.net - usual });
    const worst = variants.reduce((a, b) => (b.net > a.net ? b : a));
    max += worst.net;
    min += Math.min(...variants.map((v) => v.delta));
    // Lo que falta para la normal y para la peor (el resto seria ruido).
    for (const v of variants) if (v.isDefault || v === worst) v.missing.forEach((x) => missing.add(x));
  }
  // Con suplementos que pagan de sobra su coste, la peor puede salir por debajo de la mas barata.
  return {
    cents: max,
    minCents: Math.min(min, max),
    recipeCents: base.cents,
    takeawayCents: base.takeawayCents,
    missing: [...missing],
    scenarios: [{ option: null, cents: normal }, ...changes.map((c) => ({ option: c.option, cents: normal + c.cents }))],
  };
}

interface CostedProduct {
  name: string;
  priceCents: number;
  cost: (RecipeCost & { minCents?: number; scenarios?: CostScenario[] }) | null; // null: sin receta
}

/**
 * Coste de un combo: la suma de sus partes por la cantidad. En una parte a elegir se toma la mas
 * cara para `max` (lo prudente) y la mas barata para `min`. Tambien lo que costaria por separado.
 */
export function comboCost(slots: Pick<ComboSlotDoc, "menuItemIds" | "quantity">[], products: Map<string, CostedProduct>) {
  let min = 0;
  let max = 0;
  let takeaway = 0;
  let separate = 0;
  const missing = new Set<string>();
  for (const slot of slots) {
    const options = slot.menuItemIds.map((id: Types.ObjectId) => products.get(id.toString())).filter((p): p is CostedProduct => !!p);
    if (!options.length) continue;
    const costs = options.map((p) => {
      if (!p.cost) missing.add(`receta de ${p.name}`);
      p.cost?.missing.forEach((m) => missing.add(m));
      return p.cost?.cents ?? 0;
    });
    const minCosts = options.map((p) => p.cost?.minCents ?? p.cost?.cents ?? 0);
    min += Math.min(...minCosts) * slot.quantity;
    max += Math.max(...costs) * slot.quantity;
    takeaway += Math.max(...options.map((p) => p.cost?.takeawayCents ?? 0)) * slot.quantity;
    separate += Math.max(...options.map((p) => p.priceCents)) * slot.quantity;
  }
  return { min, max, takeaway, separate, missing: [...missing] };
}

/**
 * Formas de pedir un combo: cada parte con su primer producto (la normal) y cambiando una sola parte
 * por otro de los que se pueden elegir. Cada producto, como se pide normalmente.
 */
export function comboScenarios(slots: Pick<ComboSlotDoc, "menuItemIds" | "quantity">[], products: Map<string, CostedProduct>): CostScenario[] {
  const parts = slots
    .map((slot) =>
      slot.menuItemIds
        .map((id: Types.ObjectId) => products.get(id.toString()))
        .filter((p): p is CostedProduct => !!p)
        .map((p) => ({ name: p.name, cents: (p.cost?.scenarios?.[0]?.cents ?? 0) * slot.quantity }))
    )
    .filter((options) => options.length);
  const normal = parts.reduce((sum, options) => sum + options[0].cents, 0);
  return [
    { option: null, cents: normal },
    ...parts.flatMap((options) => options.slice(1).map((o) => ({ option: o.name, cents: normal - options[0].cents + o.cents }))),
  ];
}
