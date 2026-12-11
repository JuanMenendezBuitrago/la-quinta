import { internalEvents, INTERNAL_EVENTS, OrderCancelledPayload, OrderDeliveredPayload } from "../../config/events";
import { LoyaltyTransaction } from "./model";
import { orderRedeemedStamps, refundOrderRedemption } from "./redemption";
import { stampsRule } from "../settings/resolvers";
import { MenuItem } from "../menu/model";

/** Sellos que gana un pedido cerrado, segun la regla de Configuracion. */
export async function stampsForOrder(payload: OrderDeliveredPayload) {
  let units = payload.items.reduce((sum, item) => sum + item.quantity, 0);
  // El producto que se llevo gratis con el canje de sellos no suma sello.
  const redeemed = (await orderRedeemedStamps(payload.orderId)) > 0;
  if (redeemed) units -= 1;
  if (units <= 0) return 0; // solo el producto del canje: no gana nada
  const rule = await stampsRule();
  if (rule.mode === "PEDIDO") return rule.perOrder;
  if (rule.mode === "PRODUCTO") {
    if (!rule.categoryIds) return units * rule.perItem;
    // Solo los productos de las categorias elegidas (la de ahora del producto, no la de cuando se pidio).
    const ids = [...new Set(payload.items.map((i) => i.menuItemId))];
    const products = await MenuItem.find({ _id: { $in: ids } }).select("categoryId").lean();
    const counts = new Set(products.filter((p) => rule.categoryIds!.has(p.categoryId.toString())).map((p) => p._id.toString()));
    let counted = payload.items.reduce((sum, item) => sum + (counts.has(item.menuItemId) ? item.quantity : 0), 0);
    // Sin la linea del canje (pedidos antiguos) se descuenta de lo que cuenta, como antes.
    const freeLine = payload.redemptionLineIndex != null ? payload.items[payload.redemptionLineIndex] : null;
    if (redeemed && (!freeLine || counts.has(freeLine.menuItemId))) counted -= 1;
    return Math.max(0, counted) * rule.perItem;
  }
  // Por importe: lo pagado en productos (ya sin canje ni descuento) y sin el recargo por empaque.
  const paidForProducts = payload.totalCents - (payload.packagingCents ?? 0);
  return Math.floor(Math.max(0, paidForProducts) / rule.amountCents);
}

/**
 * Suscripcion del modulo de fidelizacion al evento interno "pedido cerrado" (entregado y, si es
 * de mesa o barra, cobrado): lo servido sin pagar no suma sellos.
 * Se registra una vez al arrancar el servidor (ver src/index.ts).
 */
export function registerLoyaltyListeners() {
  internalEvents.on(INTERNAL_EVENTS.ORDER_COMPLETED, async (payload: OrderDeliveredPayload) => {
    if (!payload.customerId) return; // pedido sin cliente registrado: no hay a quien sumar sellos
    const stamps = await stampsForOrder(payload);
    if (stamps <= 0) return;

    await LoyaltyTransaction.create({
      customerId: payload.customerId,
      stamps,
      reason: "pedido",
      orderId: payload.orderId,
    });
  });

  // Pedido cancelado con el canje de sellos como descuento: los sellos vuelven al cliente.
  internalEvents.on(INTERNAL_EVENTS.ORDER_CANCELLED, async (payload: OrderCancelledPayload) => {
    if (!payload.customerId) return;
    await refundOrderRedemption(payload.customerId, payload.orderId, "Pedido cancelado: canje devuelto");
  });
}
