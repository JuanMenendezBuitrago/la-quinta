import type { OrderClosedPayload } from "../../config/events";
import { User } from "../users/model";
import { DISCOUNT_REASON_LABELS, isTakeaway, type OrderDoc, type OrderLineOptionDoc } from "./model";

/**
 * Opciones elegidas, con la de por defecto a la que sustituyen (inventario). Tambien las de por
 * defecto: si su insumo esta en la receta no cambia nada; si no (la receta lleva solo lo fijo, como
 * el pan de una tostada), se añade su cantidad.
 */
function optionSwaps(options: OrderLineOptionDoc[]) {
  return options.map((o) => ({ fromOptionId: o.defaultOptionId?.toString() ?? null, toOptionId: o.optionId.toString() }));
}

/**
 * Instantanea de un pedido para los eventos internos ORDER_DELIVERED / ORDER_COMPLETED / ORDER_CANCELLED.
 * `closedAt` es null cuando no se conoce (pedidos cerrados antes de que se registrara
 * la fecha del cambio de estado).
 */
export async function buildClosedPayload<S extends OrderClosedPayload["status"]>(
  order: Pick<
    OrderDoc,
    "_id" | "code" | "customerId" | "items" | "totalCents" | "packagingCents" | "discount" | "redemption" | "takeaway" | "pickupSlot" | "source" | "serviceType" | "table" | "paidAt" | "paymentMethod" | "payments"
  >,
  status: S,
  closedAt: Date | null
): Promise<OrderClosedPayload & { status: S }> {
  const customer = order.customerId
    ? await User.findById(order.customerId).select("name customerCode").lean()
    : null;
  return {
    status,
    orderId: order._id.toString(),
    customerId: order.customerId?.toString() ?? null,
    totalCents: order.totalCents,
    packagingCents: order.packagingCents ?? 0,
    // Canje de sellos y descuento juntos ("Canje de sellos: Latte · Otro: cumpleaños de Ana").
    discountCents: (order.redemption?.amountCents ?? 0) + (order.discount?.amountCents ?? 0),
    discountReason: [
      order.redemption ? `${DISCOUNT_REASON_LABELS.CANJE}: ${order.redemption.name}` : "",
      order.discount ? `${DISCOUNT_REASON_LABELS[order.discount.reason]}${order.discount.note ? `: ${order.discount.note}` : ""}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
    redemptionLineIndex: order.redemption?.lineIndex ?? null,
    takeaway: isTakeaway(order),
    code: order.code,
    customerName: customer?.name ?? "",
    customerCode: customer?.customerCode ?? "",
    items: order.items.map((i) => ({
      menuItemId: i.menuItemId.toString(),
      name: i.name, quantity: i.quantity,
      priceCents: i.priceCents,
      options: (i.options ?? []).filter((o) => !o.isDefault).map((o) => o.name),
      // Las de una parte de un combo (la Leche del Cappuccino) van con esa parte, no con el combo.
      optionSwaps: optionSwaps((i.options ?? []).filter((o) => !o.comboPartIds?.length)),
      components: (i.components ?? []).map((c) => ({
        menuItemId: c.menuItemId.toString(),
        quantity: c.quantity,
        optionSwaps: optionSwaps((i.options ?? []).filter((o) => o.comboPartIds?.some((id) => id.equals(c.menuItemId)))),
      })),
    })),
    pickupSlot: order.pickupSlot.toISOString(),
    source: order.source ?? "WEB",
    serviceType: order.serviceType ?? null,
    table: order.table ?? null,
    closedAt: closedAt?.toISOString() ?? null,
    paidAt: order.paidAt?.toISOString() ?? null,
    paymentMethod: order.paymentMethod ?? null,
    payments: (order.payments ?? []).map((p) => ({ amountCents: p.amountCents, method: p.method })),
  };
}
