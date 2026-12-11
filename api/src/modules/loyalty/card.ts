import { Types } from "mongoose";
import { Order } from "../orders/model";
import { LoyaltyTransaction, LoyaltyTransactionDoc } from "./model";

/** Un sello de la tarjeta y de donde viene. */
export interface CardStamp {
  source: "pedido" | "foto" | "ajuste" | "canje";
  productName: string | null;
  orderId: string | null;
  note: string | null;
  earnedAt: Date;
}

/**
 * Los sellos que tiene ahora el cliente, uno a uno y del mas antiguo al mas nuevo, con el producto
 * que lo justifico (o la foto, o el ajuste). El ledger solo guarda sumas: se reparte cada movimiento
 * positivo en sellos sueltos y cada negativo (canje, ajuste a la baja) se lleva los mas antiguos.
 * Con la tarjeta llena no se suman mas, asi que no deberia pasar de `rewardThreshold` (salvo saldos
 * de antes de esa regla o un canje devuelto).
 */
export function stampsFromLedger(history: Pick<LoyaltyTransactionDoc, "stamps" | "reason" | "orderId" | "note" | "items" | "createdAt">[]): CardStamp[] {
  const stamps: CardStamp[] = [];
  const sorted = [...history].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  for (const tx of sorted) {
    if (tx.stamps < 0) {
      stamps.splice(0, -tx.stamps);
      continue;
    }
    const base = { source: tx.reason, orderId: tx.orderId?.toString() ?? null, note: tx.note ?? null, earnedAt: tx.createdAt };
    let left = tx.stamps;
    for (const item of tx.items ?? []) {
      for (let i = 0; i < item.stamps && left > 0; i++, left--) stamps.push({ ...base, productName: item.name });
    }
    for (; left > 0; left--) stamps.push({ ...base, productName: null });
  }
  return stamps;
}

export async function cardStamps(customerId: string | Types.ObjectId) {
  const history = await LoyaltyTransaction.find({ customerId }).select("stamps reason orderId note items createdAt").lean();
  return stampsFromLedger(history);
}

/** Para GraphQL: con el codigo del pedido y las fechas en texto. */
export async function cardStampsView(customerId: string | Types.ObjectId) {
  const stamps = await cardStamps(customerId);
  const orderIds = [...new Set(stamps.map((s) => s.orderId).filter(Boolean))] as string[];
  const codes = new Map((await Order.find({ _id: { $in: orderIds } }).select("code").lean()).map((o) => [o._id.toString(), o.code]));
  return stamps.map((s) => ({
    source: s.source,
    productName: s.productName,
    orderCode: s.orderId ? codes.get(s.orderId) ?? null : null,
    note: s.note,
    earnedAt: s.earnedAt.toISOString(),
  }));
}

/**
 * Sellos por foto que ya lleva la tarjeta (con la tarjeta llena no se suman mas, asi que es una
 * sola). Con el tope de Configuracion, decide si una foto aprobada aun suma sello.
 */
export async function photoStampsInCard(customerId: string | Types.ObjectId, threshold: number) {
  const stamps = await cardStamps(customerId);
  return stamps.slice(0, threshold).filter((s) => s.source === "foto").length;
}
