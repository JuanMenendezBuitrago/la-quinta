import { Types } from "mongoose";
import { ComboSlotDoc } from "../menu/model";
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

interface CostedProduct {
  name: string;
  priceCents: number;
  cost: RecipeCost | null; // null: sin receta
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
    min += Math.min(...costs) * slot.quantity;
    max += Math.max(...costs) * slot.quantity;
    takeaway += Math.max(...options.map((p) => p.cost?.takeawayCents ?? 0)) * slot.quantity;
    separate += Math.max(...options.map((p) => p.priceCents)) * slot.quantity;
  }
  return { min, max, takeaway, separate, missing: [...missing] };
}
