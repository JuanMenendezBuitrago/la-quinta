import { internalEvents, INTERNAL_EVENTS, OrderCancelledPayload, OrderDeliveredPayload } from "../../config/events";
import { Types } from "mongoose";
import { LoyaltyItemDoc, LoyaltyTransaction } from "./model";
import { orderRedeemedStamps, refundOrderRedemption, roomOnCard, withCardLock } from "./redemption";
import { stampsRule } from "../settings/resolvers";
import { MenuItem } from "../menu/model";

/**
 * Sellos que gana un pedido cerrado, segun la regla de Configuracion, y (modo por producto) que
 * productos los dan.
 */
export async function stampsForOrder(payload: OrderDeliveredPayload): Promise<{ stamps: number; items: LoyaltyItemDoc[] }> {
  const none = { stamps: 0, items: [] };
  let units = payload.items.reduce((sum, item) => sum + item.quantity, 0);
  // El producto que se llevo gratis con el canje de sellos no suma sello.
  const redeemed = (await orderRedeemedStamps(payload.orderId)) > 0;
  if (redeemed) units -= 1;
  if (units <= 0) return none; // solo el producto del canje: no gana nada
  const rule = await stampsRule();
  if (rule.mode === "PEDIDO") return { stamps: rule.perOrder, items: [] };
  if (rule.mode === "PRODUCTO") {
    // Solo los productos de las categorias elegidas (la de ahora del producto, no la de cuando se
    // pidio); sin categorias elegidas, todos.
    let counts: (menuItemId: string) => boolean = () => true;
    if (rule.categoryIds) {
      const ids = [...new Set(payload.items.map((i) => i.menuItemId))];
      const products = await MenuItem.find({ _id: { $in: ids } }).select("categoryId").lean();
      const set = new Set(products.filter((p) => rule.categoryIds!.has(p.categoryId.toString())).map((p) => p._id.toString()));
      counts = (id) => set.has(id);
    }
    // Unidades que cuentan, por producto
    const byProduct = new Map<string, { name: string; units: number }>();
    for (const item of payload.items) {
      if (!counts(item.menuItemId)) continue;
      const entry = byProduct.get(item.menuItemId) ?? { name: item.name, units: 0 };
      entry.units += item.quantity;
      byProduct.set(item.menuItemId, entry);
    }
    // La unidad gratis del canje no cuenta. Sin la linea del canje (pedidos antiguos), se quita de la
    // primera que cuente.
    if (redeemed) {
      const freeLine = payload.redemptionLineIndex != null ? payload.items[payload.redemptionLineIndex] : null;
      const entry = freeLine ? byProduct.get(freeLine.menuItemId) : byProduct.values().next().value;
      if (entry) entry.units -= 1;
    }
    const items = [...byProduct.entries()]
      .filter(([, e]) => e.units > 0)
      .map(([id, e]) => ({ menuItemId: new Types.ObjectId(id), name: e.name, stamps: e.units * rule.perItem }));
    return { stamps: items.reduce((sum, i) => sum + i.stamps, 0), items };
  }
  // Por importe: lo pagado en productos (ya sin canje ni descuento) y sin el recargo por empaque.
  const paidForProducts = payload.totalCents - (payload.packagingCents ?? 0);
  return { stamps: Math.floor(Math.max(0, paidForProducts) / rule.amountCents), items: [] };
}

/** Suma los sellos de un pedido cerrado, los que quepan en la tarjeta. */
async function earnStamps(payload: OrderDeliveredPayload, customerId: string) {
  const earned = await stampsForOrder(payload);
  if (earned.stamps <= 0) return;
  // En fila con los demas movimientos del cliente: dos pedidos cobrados a la vez verian los dos el
  // mismo hueco y la tarjeta pasaria del tope.
  await withCardLock(customerId, async () => {
    // Con la tarjeta llena no se suman mas hasta que se canjea: solo los que caben, y de los
    // productos, los primeros del pedido.
    const stamps = Math.min(earned.stamps, await roomOnCard(customerId));
    if (stamps <= 0) return;
    let left = stamps;
    const items = earned.items
      .map((i) => {
        const kept = Math.min(i.stamps, left);
        left -= kept;
        return { ...i, stamps: kept };
      })
      .filter((i) => i.stamps > 0);

    await LoyaltyTransaction.create({
      customerId,
      stamps,
      reason: "pedido",
      orderId: payload.orderId,
      items: items.length ? items : undefined,
    });
  });
}

/**
 * Suscripcion del modulo de fidelizacion al evento interno "pedido cerrado" (entregado y, si es
 * de mesa o barra, cobrado): lo servido sin pagar no suma sellos.
 * Se registra una vez al arrancar el servidor (ver src/index.ts).
 */
export function registerLoyaltyListeners() {
  internalEvents.on(INTERNAL_EVENTS.ORDER_COMPLETED, async (payload: OrderDeliveredPayload) => {
    if (!payload.customerId) return; // pedido sin cliente registrado: no hay a quien sumar sellos
    try {
      await earnStamps(payload, payload.customerId);
    } catch (err) {
      // El pedido ya esta cobrado: que falle esto no debe tumbar la API (nadie espera este aviso). Con
      // el codigo, el personal puede sumarlos a mano.
      console.error(`[loyalty] no se pudieron sumar los sellos del pedido ${payload.code}:`, err);
    }
  });

  // Pedido cancelado con el canje de sellos como descuento: los sellos vuelven al cliente.
  internalEvents.on(INTERNAL_EVENTS.ORDER_CANCELLED, async (payload: OrderCancelledPayload) => {
    if (!payload.customerId) return;
    await refundOrderRedemption(payload.customerId, payload.orderId, "Pedido cancelado: canje devuelto");
  });
}
