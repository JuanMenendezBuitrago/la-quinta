import { Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { supplyUnitPrice } from "../inventory/cost";
import { Preparation, Supply, SupplyDoc } from "../inventory/model";
import { computeProductCosts, loadCostData } from "../inventory/productCosts";
import { CostChange, CostChangeDoc } from "./model";

const gestion = (ctx: GraphQLContext) => requireStaff(ctx, ["gestion"]);

const MAX_CHANGES = 1000;
const round = (n: number) => Math.round(n * 100) / 100;
const unitCost = (cents: number, qty?: number) => (qty ? cents / qty : null);

interface Rise {
  supply: SupplyDoc;
  first: CostChangeDoc;
  last: CostChangeDoc;
  ids: string[];
  from: number;
  to: number;
}

/**
 * Insumos que cuestan mas que antes de los cambios sin revisar. Se compara con el coste de ahora y no
 * se suman cambios: una errata corregida, o una subida que luego baja, no avisa.
 */
async function pendingRises(): Promise<Rise[]> {
  const changes = await CostChange.find({ affectsCost: true, reviewedAt: null }).sort({ at: 1, _id: 1 }).lean<CostChangeDoc[]>();
  if (!changes.length) return [];
  const bySupply = new Map<string, CostChangeDoc[]>();
  for (const c of changes) bySupply.set(String(c.supplyId), [...(bySupply.get(String(c.supplyId)) ?? []), c]);
  const ids = [...bySupply.keys()];
  const [supplies, preparations] = await Promise.all([
    Supply.find({ _id: { $in: ids }, active: true }).lean<SupplyDoc[]>(),
    // Una elaboracion se costea con su receta: su propio precio no cuenta.
    Preparation.find({ supplyId: { $in: ids } }).select("supplyId").lean(),
  ]);
  const made = new Set(preparations.map((p) => p.supplyId.toString()));
  return supplies.flatMap((supply) => {
    const list = bySupply.get(supply._id.toString())!;
    const from = unitCost(list[0].fromCents, list[0].fromQty);
    const to = supplyUnitPrice(supply);
    if (made.has(supply._id.toString()) || from == null || to == null || to <= from * 1.0001) return [];
    return [{ supply, first: list[0], last: list[list.length - 1], ids: list.map((c) => c._id.toString()), from, to }];
  });
}

/** Productos a los que les sube el coste por esta subida (con el resto de insumos a su precio de ahora). */
function affectedProducts(data: Awaited<ReturnType<typeof loadCostData>>, now: ReturnType<typeof computeProductCosts>, rise: Rise) {
  const id = rise.supply._id.toString();
  const before = computeProductCosts(
    data,
    data.supplies.map((s) => (s._id.toString() === id ? { ...s, packPriceCents: rise.first.fromCents, packQty: rise.first.fromQty } : s))
  );
  const beforeById = new Map(before.map((p) => [p.menuItemId, p]));
  const margin = (p: { priceCents: number; toCents: number }) => (p.priceCents ? 1 - p.toCents / p.priceCents : -Infinity);
  return now
    .filter((p) => !p.onlyInCombos)
    .flatMap((p) => {
      const old = beforeById.get(p.menuItemId)!.scenarios;
      const risen = p.scenarios
        .map((s, i) => ({ option: s.option, fromCents: old[i].cents, toCents: s.cents }))
        .filter((s) => s.toCents - s.fromCents > 0.01);
      if (!risen.length) return [];
      // La forma normal de pedirlo; si no le afecta, la opcion a la que mas.
      const shown = risen.find((s) => s.option === null) ?? risen.reduce((a, b) => (b.toCents - b.fromCents > a.toCents - a.fromCents ? b : a));
      return [{
        menuItemId: p.menuItemId,
        name: p.name,
        priceCents: p.priceCents,
        option: shown.option,
        fromCents: round(shown.fromCents),
        toCents: round(shown.toCents),
        incomplete: p.missing.length > 0,
      }];
    })
    .sort((a, b) => margin(a) - margin(b));
}

export const costsResolvers = {
  Query: {
    costAlerts: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      gestion(ctx);
      const rises = await pendingRises();
      if (!rises.length) return [];
      const data = await loadCostData();
      const now = computeProductCosts(data);
      return rises
        .sort((a, b) => +b.last.at - +a.last.at)
        .map((r) => ({
          supplyId: r.supply._id.toString(),
          supplyName: r.supply.name,
          unit: r.supply.unit,
          fromUnitCents: r.from,
          toUnitCents: r.to,
          at: r.last.at.toISOString(),
          changeIds: r.ids,
          products: affectedProducts(data, now, r),
        }));
    },
    costAlertsCount: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      gestion(ctx);
      return (await pendingRises()).length;
    },
    costChanges: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      gestion(ctx);
      const list = await CostChange.find().sort({ at: -1, _id: -1 }).limit(MAX_CHANGES).lean<CostChangeDoc[]>();
      return list.map((c) => ({
        ...c,
        id: c._id.toString(),
        at: c.at.toISOString(),
        supplyId: c.supplyId?.toString() ?? null,
        supplierId: c.supplierId?.toString() ?? null,
        priceId: c.priceId?.toString() ?? null,
        fromUnitCents: unitCost(c.fromCents, c.fromQty),
        toUnitCents: unitCost(c.toCents, c.toQty),
      }));
    },
  },
  Mutation: {
    reviewCostChanges: async (_: unknown, args: { ids: string[] }, ctx: GraphQLContext) => {
      gestion(ctx);
      if (!args.ids.every((id) => Types.ObjectId.isValid(id))) throw new Error("Cambio no encontrado");
      await CostChange.updateMany({ _id: { $in: args.ids }, reviewedAt: null }, { $set: { reviewedAt: new Date() } });
      return (await pendingRises()).length;
    },
  },
};
