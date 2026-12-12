import { env } from "../../config/env";
import { MenuCategory, MenuItem } from "../menu/model";
import { Order } from "../orders/model";
import { currentSnapshot } from "./history";
import { PriceDraft, PriceList } from "./model";
import { raisePrice, ROUNDINGS } from "./raise";

/**
 * Simulacion de tarifas: cuanto se habria ingresado si lo vendido (pedidos entregados del periodo)
 * se hubiera cobrado con los precios de cada tarifa, frente a lo que se cobro de verdad.
 *
 * Por linea: el precio base del producto en la tarifa mas el suplemento de cada opcion elegida en la
 * tarifa, sin ofertas. Lo que la tarifa no tiene (una programada solo guarda lo que cambia, y una
 * antigua no conoce los productos nuevos) va al precio actual de la carta; si el producto ya no
 * existe, o la opcion es de un combo, al precio cobrado. Son ingresos de productos: sin recargo de
 * empaque y sin canjes ni descuentos de todo el pedido, que no dependen de la tarifa.
 *
 * Ademas de las tarifas guardadas, dos comparaciones que no son tarifas: el borrador de «Subida»
 * (si hay) y una subida hipotetica de un % sobre la carta actual (productos y suplementos), con el
 * mismo redondeo hacia arriba que la propuesta de subida.
 */
const ALLOWED_DAYS = [0, 7, 30, 90, 365]; // 0: desde el principio
const OTHER_CATEGORY = "otros";

const storeDay = new Intl.DateTimeFormat("en-CA", { timeZone: env.storeTimeZone, year: "numeric", month: "2-digit", day: "2-digit" });

interface SimLine {
  menuItemId: unknown;
  priceCents: number;
  regularPriceCents?: number;
  quantity: number;
  options?: { optionId: unknown; priceDeltaCents: number }[];
}

export async function priceSimulation(days: number, percent: number | null = null, roundTo = 500) {
  if (!ALLOWED_DAYS.includes(days)) throw new Error("Periodo no valido");
  if (percent != null && (!Number.isFinite(percent) || percent < -50 || percent > 100)) throw new Error("La subida tiene que estar entre -50 % y 100 %");
  if (!ROUNDINGS.includes(roundTo)) throw new Error("Redondeo no valido");
  const match: Record<string, unknown> = { status: "ENTREGADO" };
  if (days) match.createdAt = { $gte: new Date(Date.now() - days * 86_400_000) };

  const [orders, lists, snapshot, items, categories, draft] = await Promise.all([
    Order.find(match).select("createdAt items.menuItemId items.priceCents items.regularPriceCents items.quantity items.options.optionId items.options.priceDeltaCents").lean(),
    PriceList.find({ status: { $in: ["APLICADA", "PROGRAMADA"] } }).sort({ effectiveAt: -1, createdAt: -1 }).lean(),
    currentSnapshot(),
    MenuItem.find().select("categoryId").lean(),
    MenuCategory.find().select("name order").sort({ order: 1 }).lean(),
    PriceDraft.findOne().lean(),
  ]);

  const currentItem = new Map(snapshot.items.map((i) => [String(i.menuItemId), i.priceCents]));
  const currentOption = new Map(snapshot.options.map((o) => [String(o.optionId), o.priceDeltaCents]));
  const categoryOf = new Map(items.map((i) => [String(i._id), String(i.categoryId)]));
  const current = lists.find((l) => l.status === "APLICADA");

  type Tariff = {
    id: string;
    name: string;
    status: string; // APLICADA | PROGRAMADA | BORRADOR | SIMULADA
    effectiveAt: Date | null;
    current: boolean;
    items: Map<string, number>;
    options: Map<string, number>;
  };
  const tariffs: Tariff[] = lists.map((l) => ({
    id: l._id.toString(),
    name: l.name,
    status: l.status,
    effectiveAt: l.effectiveAt,
    current: !!current && current._id.equals(l._id),
    items: new Map(l.items.map((i) => [String(i.menuItemId), i.priceCents])),
    options: new Map(l.options.map((o) => [String(o.optionId), o.priceDeltaCents])),
  }));
  if (draft && (draft.items.length || draft.options.length)) {
    tariffs.push({
      id: "borrador",
      name: draft.name?.trim() ? `Borrador: ${draft.name.trim()}` : "Borrador de la subida",
      status: "BORRADOR",
      effectiveAt: null,
      current: false,
      items: new Map(draft.items.map((r) => [String(r.id), r.newCents])),
      options: new Map(draft.options.map((r) => [String(r.id), r.newCents])),
    });
  }
  if (percent != null) {
    tariffs.push({
      id: "simulada",
      name: `${percent >= 0 ? "Subida" : "Bajada"} del ${Math.abs(percent).toLocaleString("es-CO", { maximumFractionDigits: 2 })} %`,
      status: "SIMULADA",
      effectiveAt: null,
      current: false,
      items: new Map(snapshot.items.map((i) => [String(i.menuItemId), raisePrice(i.priceCents, percent, roundTo)])),
      options: new Map(snapshot.options.map((o) => [String(o.optionId), raisePrice(o.priceDeltaCents, percent, roundTo)])),
    });
  }

  // Por categoria: unidades, lo cobrado y lo de cada tarifa (en el orden de tariffs).
  const byCategory = new Map<string, { units: number; chargedCents: number; totals: number[] }>();
  let units = 0;
  let chargedCents = 0;
  let offerDiscountCents = 0; // lo que rebajaron las ofertas por franja
  const salesDays = new Set<string>(); // dias (hora de la tienda) con algun pedido entregado
  let unpricedUnits = 0; // productos que ya no estan en la carta ni en la tarifa: van al precio cobrado
  const totals = tariffs.map(() => 0);

  let firstSaleAt: Date | null = null;
  let lastSaleAt: Date | null = null;
  for (const order of orders) {
    if (!firstSaleAt || order.createdAt < firstSaleAt) firstSaleAt = order.createdAt;
    if (!lastSaleAt || order.createdAt > lastSaleAt) lastSaleAt = order.createdAt;
    salesDays.add(storeDay.format(order.createdAt));
    for (const line of order.items as SimLine[]) {
      const id = String(line.menuItemId);
      const qty = line.quantity;
      const catId = categoryOf.get(id) ?? OTHER_CATEGORY;
      let cat = byCategory.get(catId);
      if (!cat) byCategory.set(catId, (cat = { units: 0, chargedCents: 0, totals: tariffs.map(() => 0) }));
      units += qty;
      chargedCents += line.priceCents * qty;
      cat.units += qty;
      cat.chargedCents += line.priceCents * qty;
      if (!currentItem.has(id)) unpricedUnits += qty;
      if (line.regularPriceCents != null) offerDiscountCents += Math.max(0, line.regularPriceCents - line.priceCents) * qty;

      tariffs.forEach((t, idx) => {
        const base = t.items.get(id) ?? currentItem.get(id);
        let unit: number;
        if (base == null) unit = line.priceCents;
        else {
          unit = base;
          for (const o of line.options ?? []) {
            const oid = String(o.optionId);
            unit += t.options.get(oid) ?? currentOption.get(oid) ?? o.priceDeltaCents;
          }
        }
        totals[idx] += unit * qty;
        cat!.totals[idx] += unit * qty;
      });
    }
  }

  const categoryRows = [
    ...categories.map((c) => ({ categoryId: String(c._id), categoryName: c.name })),
    { categoryId: OTHER_CATEGORY, categoryName: "Ya no están en la carta" },
  ]
    .filter((c) => byCategory.has(c.categoryId))
    .map((c) => ({ ...c, ...byCategory.get(c.categoryId)! }));

  return {
    days,
    orders: orders.length,
    units,
    chargedCents,
    offerDiscountCents,
    salesDays: salesDays.size,
    firstSaleAt: firstSaleAt?.toISOString() ?? null,
    lastSaleAt: lastSaleAt?.toISOString() ?? null,
    unpricedUnits,
    priceLists: tariffs.map((t, idx) => ({
      priceListId: t.id,
      name: t.name,
      status: t.status,
      effectiveAt: t.effectiveAt?.toISOString() ?? null,
      current: t.current,
      totalCents: totals[idx],
    })),
    categories: categoryRows,
  };
}
