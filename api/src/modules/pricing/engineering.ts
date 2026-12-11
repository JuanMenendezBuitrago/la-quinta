import { GraphQLContext } from "../../graphql/context";
import { inventoryResolvers } from "../inventory/resolvers";
import { MenuItem } from "../menu/model";
import { Order } from "../orders/model";

/**
 * Ingenieria de carta (matriz de Kasavana y Smith), por categoria: cada producto se clasifica por
 * lo que se vende (popularidad) y lo que deja cada unidad (margen de contribucion = precio medio
 * de venta - coste de materia prima).
 *
 *  - Popular: sus unidades llegan al 70 % de lo que tocaria si todos los de la categoria se
 *    vendieran igual (umbral clasico de la tecnica).
 *  - Margen alto: su margen por unidad llega a la media de la categoria, ponderada por las ventas.
 *
 * ESTRELLA (popular, margen alto), CABALLO (popular, margen bajo), ROMPECABEZAS (poco popular,
 * margen alto), PERRO (ni una cosa ni otra). Sin receta, o con insumos sin precio en
 * Inventario, el coste no es fiable (saldria mas barato de lo que es) y no se clasifica: SIN_COSTE.
 *
 * Por categoria y no en toda la carta: un brunch y un espresso no compiten por el mismo pedido.
 * Ventas: pedidos entregados en el periodo, al precio cobrado (suplementos y ofertas incluidos;
 * los descuentos de todo el pedido no se reparten).
 */
export type EngineeringClass = "ESTRELLA" | "CABALLO" | "ROMPECABEZAS" | "PERRO" | "SIN_COSTE";

const POPULARITY_FACTOR = 0.7;
const ALLOWED_DAYS = [7, 30, 90, 365];

interface CostRow {
  menuItemId: string;
  name: string;
  categoryId: string;
  categoryName: string;
  priceCents: number;
  available: boolean;
  onlyInCombos: boolean;
  costCents: number | null;
  missing: string[];
}

export async function menuEngineering(days: number, ctx: GraphQLContext) {
  if (!ALLOWED_DAYS.includes(days)) throw new Error("Periodo no valido");
  const since = new Date(Date.now() - days * 86_400_000);

  // Los costes, exactamente como en "Carta" (misma consulta, que ya exige gestion).
  const costs = (await (inventoryResolvers.Query.productCosts as any)(null, {}, ctx)) as CostRow[];
  const [sales, featuredItems] = await Promise.all([
    Order.aggregate<{ _id: unknown; units: number; revenue: number }>([
      { $match: { status: "ENTREGADO", createdAt: { $gte: since } } },
      { $unwind: "$items" },
      {
        $group: {
          _id: "$items.menuItemId",
          units: { $sum: "$items.quantity" },
          revenue: { $sum: { $multiply: ["$items.priceCents", "$items.quantity"] } },
        },
      },
    ]),
    MenuItem.find({ featured: true }).select("_id").lean(),
  ]);
  const salesById = new Map(sales.map((s) => [String(s._id), s]));
  const featured = new Set(featuredItems.map((i) => i._id.toString()));

  // Los que estan en la carta (a la vista y sueltos) y los que se vendieron en el periodo.
  const rows = costs
    .filter((c) => (c.available && !c.onlyInCombos) || salesById.has(c.menuItemId))
    .map((c) => {
      const s = salesById.get(c.menuItemId);
      const units = s?.units ?? 0;
      const avgPriceCents = units ? Math.round(s!.revenue / units) : c.priceCents;
      const costIssue = c.costCents == null ? "SIN_RECETA" : c.missing?.length ? "FALTAN_PRECIOS" : null;
      const costCents = costIssue ? null : c.costCents;
      const marginCents = costCents == null ? null : Math.round(avgPriceCents - costCents);
      return {
        menuItemId: c.menuItemId,
        name: c.name,
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        featured: featured.has(c.menuItemId),
        available: c.available && !c.onlyInCombos,
        units,
        avgPriceCents,
        costCents: costCents == null ? null : Math.round(costCents),
        costIssue,
        missingSupplies: costIssue === "FALTAN_PRECIOS" ? c.missing : [],
        marginCents,
        marginPct: marginCents == null || !avgPriceCents ? null : Math.round((marginCents / avgPriceCents) * 1000) / 10,
        totalMarginCents: marginCents == null ? null : marginCents * units,
      };
    });

  // Por categoria, en el orden de la carta (productCosts ya viene ordenado).
  const categories: { categoryId: string; categoryName: string; rows: typeof rows }[] = [];
  for (const row of rows) {
    let cat = categories.find((c) => c.categoryId === row.categoryId);
    if (!cat) categories.push((cat = { categoryId: row.categoryId, categoryName: row.categoryName, rows: [] }));
    cat.rows.push(row);
  }

  return {
    days,
    categories: categories.map((cat) => {
      const totalUnits = cat.rows.reduce((sum, r) => sum + r.units, 0);
      const popularityThreshold = cat.rows.length ? (totalUnits / cat.rows.length) * POPULARITY_FACTOR : 0;
      const withCost = cat.rows.filter((r) => r.marginCents != null);
      const unitsWithCost = withCost.reduce((sum, r) => sum + r.units, 0);
      // Media ponderada por las ventas; sin ventas, la media simple.
      const marginThreshold = withCost.length
        ? unitsWithCost
          ? withCost.reduce((sum, r) => sum + r.marginCents! * r.units, 0) / unitsWithCost
          : withCost.reduce((sum, r) => sum + r.marginCents!, 0) / withCost.length
        : null;
      return {
        categoryId: cat.categoryId,
        categoryName: cat.categoryName,
        totalUnits,
        popularityThreshold: Math.round(popularityThreshold * 10) / 10,
        marginThresholdCents: marginThreshold == null ? null : Math.round(marginThreshold),
        items: cat.rows
          .map((r) => {
            const popular = r.units > 0 && r.units >= popularityThreshold;
            const highMargin = r.marginCents != null && marginThreshold != null && r.marginCents >= marginThreshold;
            const kind: EngineeringClass =
              r.marginCents == null ? "SIN_COSTE" : popular ? (highMargin ? "ESTRELLA" : "CABALLO") : highMargin ? "ROMPECABEZAS" : "PERRO";
            return {
              ...r,
              sharePct: totalUnits ? Math.round((r.units / totalUnits) * 1000) / 10 : 0,
              popular,
              class: kind,
            };
          })
          .sort((a, b) => b.units - a.units || a.name.localeCompare(b.name, "es")),
      };
    }),
  };
}
