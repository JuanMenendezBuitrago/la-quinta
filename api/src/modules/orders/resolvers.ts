import { withFilter } from "graphql-subscriptions";
import { Types, type QueryFilter } from "mongoose";
import { GraphQLContext, requireCustomer, requireStaff, wsSessionStillValid } from "../../graphql/context";
import { ALLOWED_FROM, AWAITING_PAYMENT, CUSTOMER_TABLES, NO_PARTIAL_PAYMENTS, OPEN_ORDER, checkCashReceived, isTakeaway, Order, OrderDiscountDoc, OrderDoc, OrderStatus, PAYMENT_METHODS, PaymentMethod, STATUS_LABELS, ServiceType } from "./model";
import { tryComplete } from "./complete";
import { nextPartAmount, paidCents, paidUnits, remainingCents } from "./split";
import { buildOrderLines, createWithUniqueCode, type OrderLineRequest } from "./create";
import { buildDiscount, buildRedemption, rebaseDiscount, type OrderDiscountInput, type OrderRedemptionInput } from "./discount";
import { assertRewardAvailable, redeemForOrder, refundOrderRedemption } from "../loyalty/redemption";
import { checkRedeemCode, consumeRedeemCode } from "../loyalty/redeemCode";
import { MenuItem } from "../menu/model";
import { StaffUser, User } from "../users/model";
import { EVENTS } from "../../config/pubsub";
import { internalEvents, INTERNAL_EVENTS } from "../../config/events";
import { buildClosedPayload } from "./closed";
import { deleteClosedOrder } from "./delete";
import { updateStaffOrder, type StaffOrderUpdateInput } from "./update";
import { getOpeningHours, orderQueueEnabled, packagingFeeCents, rewardMenuItem, staffOnlyOrders } from "../settings/resolvers";
import { pickupOutsideHoursReason } from "../settings/openingHours";


function iso(value: unknown) {
  return value ? new Date(value as string).toISOString() : null;
}
// Ventana de "los mas pedidos": lo reciente, para que siga a los cambios de carta y de temporada.
const TOP_ITEMS_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
// Margen para relojes algo desfasados y para el rato que el cliente pasa en el carrito.
const PICKUP_PAST_TOLERANCE_MS = 5 * 60 * 1000;

/** El descuento que pide el panel es el mismo que ya tiene el pedido (solo se toco el canje). */
function sameDiscount(current: OrderDiscountDoc | null | undefined, input: OrderDiscountInput) {
  if (!current || current.reason !== input.reason || (current.note || null) !== (input.note?.trim() || null)) return false;
  return current.percent ? current.percent === input.percent : !input.percent && current.amountCents === input.amountCents;
}

async function activeCustomerExists(customerId: string) {
  return !!(await User.exists({ _id: customerId, deletedAt: { $exists: false } }));
}

/** Quien cobro el pedido; una sola consulta aunque se pidan nombre y avatar. */
const paidByCache = new WeakMap<object, Promise<{ name?: string; avatar?: string | null } | null>>();
function paidBy(doc: any) {
  if (!doc.paidByStaffId) return null;
  let found = paidByCache.get(doc);
  if (!found) {
    found = StaffUser.findById(doc.paidByStaffId).select("name avatar").lean().then((s: any) => s ?? null);
    paidByCache.set(doc, found);
  }
  return found;
}

async function staffNameOf(staffId: unknown) {
  if (!staffId) return null;
  const who = await StaffUser.findById(staffId).select("name").lean();
  return who?.name ?? null;
}

export const ordersResolvers = {
  Query: {
    myOrders: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      return Order.find({ customerId }).sort({ createdAt: -1 }).exec();
    },
    orderQueue: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      return Order.find(OPEN_ORDER).sort({ createdAt: 1 }).exec();
    },
    orderHistory: async (
      _: unknown,
      args: {
        limit?: number;
        from?: string | null;
        to?: string | null;
        staffId?: string | null;
        customerId?: string | null;
        place?: string | null;
        paymentMethod?: string | null;
        menuItemId?: string | null;
      },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["barra", "gestion"]);
      // Cerrados o cancelados: lo servido sin cobrar sigue en la cola, no aqui.
      const filter: Record<string, unknown> = {
        $or: [{ status: "CANCELADO" }, { status: "ENTREGADO", completedAt: { $exists: true } }],
      };
      const date = (value: string, label: string) => {
        const d = new Date(value);
        if (Number.isNaN(d.getTime())) throw new Error(`Fecha ${label} no valida`);
        return d;
      };
      if (args.from || args.to) {
        filter.updatedAt = {
          ...(args.from ? { $gte: date(args.from, "desde") } : {}),
          ...(args.to ? { $lt: date(args.to, "hasta") } : {}),
        };
      }
      const id = (value: string) => {
        if (!Types.ObjectId.isValid(value)) throw new Error("Identificador no valido");
        return new Types.ObjectId(value);
      };
      // Quien lo tomo, le cambio el estado en algun momento (el alta del personal tambien queda ahi)
      // o lo cobro, entero o una parte (al cobrar una mesa no cambia el estado). Ya hay un $or: van juntos en un $and.
      const and: Record<string, unknown>[] = [];
      if (args.staffId) {
        const staffId = id(args.staffId);
        and.push({ $or: [{ "statusHistory.staffId": staffId }, { paidByStaffId: staffId }, { "payments.staffId": staffId }] });
      }
      if (args.customerId) filter.customerId = id(args.customerId);
      // Que lleve ese producto (en cualquier linea).
      if (args.menuItemId) filter["items.menuItemId"] = id(args.menuItemId);
      // Donde: una mesa o la barra, para llevar, o web para recoger (sin servicio).
      if (args.place) {
        if (args.place === "LLEVAR") filter.serviceType = "LLEVAR";
        else if (args.place === "WEB") filter.serviceType = { $exists: false };
        else if (CUSTOMER_TABLES.includes(args.place)) Object.assign(filter, { serviceType: "MESA", table: args.place });
        else throw new Error("Esa mesa no existe");
      }
      // Como se cobro: entero o alguna de sus partes (cuenta dividida) con ese metodo. SIN_METODO:
      // entregados y cerrados sin metodo (lo que el cierre de caja cuenta como "sin metodo").
      if (args.paymentMethod) {
        if (args.paymentMethod === "SIN_METODO") {
          filter.status = "ENTREGADO";
          and.push({ paymentMethod: null }, { $or: [{ payments: { $exists: false } }, { payments: { $size: 0 } }] });
        } else if (PAYMENT_METHODS.includes(args.paymentMethod as PaymentMethod)) {
          and.push({ $or: [{ paymentMethod: args.paymentMethod }, { "payments.method": args.paymentMethod }] });
        } else throw new Error("Metodo de pago no valido");
      }
      if (and.length) filter.$and = and;
      const limit = Math.min(Math.max(args.limit ?? 50, 1), 200);
      return Order.find(filter).sort({ updatedAt: -1 }).limit(limit).exec();
    },
    topMenuItems: async (_: unknown, args: { limit?: number | null }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      const limit = Math.min(Math.max(args.limit ?? 5, 1), 20);
      const rows = await Order.aggregate<{ _id: Types.ObjectId }>([
        { $match: { status: { $ne: "CANCELADO" }, createdAt: { $gte: new Date(Date.now() - TOP_ITEMS_WINDOW_MS) } } },
        { $unwind: "$items" },
        { $group: { _id: "$items.menuItemId", units: { $sum: "$items.quantity" } } },
        { $sort: { units: -1, _id: 1 } },
        { $limit: limit },
      ]);
      return rows.map((r) => r._id.toString());
    },
  },
  Order: {
    id: (doc: any) => doc._id.toString(),
    customer: (doc: any) => (doc.customerId ? User.findById(doc.customerId).exec() : null),
    // Por Redis los eventos viajan como JSON: las fechas llegan como string, no como Date.
    pickupSlot: (doc: any) => new Date(doc.pickupSlot).toISOString(),
    createdAt: (doc: any) => new Date(doc.createdAt).toISOString(),
    updatedAt: (doc: any) => new Date(doc.updatedAt).toISOString(),
    deliveredAt: (doc: any) => iso(doc.deliveredAt),
    editedAt: (doc: any) => iso(doc.editedAt),
    editedByName: (doc: any) => staffNameOf(doc.editedByStaffId),
    packagingCents: (doc: any) => doc.packagingCents ?? 0,
    takeaway: (doc: any) => isTakeaway(doc),
    // Una sola consulta por pedido para el nombre y el avatar del personal que hizo cada cambio.
    statusHistory: async (doc: any) => {
      const history: any[] = doc.statusHistory ?? [];
      const staffIds = [...new Set(history.map((h) => h.staffId?.toString()).filter(Boolean))];
      const staff = staffIds.length ? await StaffUser.find({ _id: { $in: staffIds } }).select("name avatar").lean() : [];
      const staffById = new Map(staff.map((s) => [s._id.toString(), s]));
      return history.map((h) => {
        const who = h.staffId ? staffById.get(h.staffId.toString()) : undefined;
        return {
          status: h.status,
          at: new Date(h.at).toISOString(),
          staffName: who?.name ?? null,
          staffAvatar: who?.avatar ?? null,
        };
      });
    },
    redemption: (doc: any) => doc.redemption ?? null,
    discount: (doc: any) => doc.discount ?? null,
    paidAt: (doc: any) => iso(doc.paidAt),
    paymentMethod: (doc: any) => doc.paymentMethod ?? null,
    paidByName: async (doc: any) => (await paidBy(doc))?.name ?? null,
    paidByAvatar: async (doc: any) => (await paidBy(doc))?.avatar ?? null,
    cashReceivedCents: (doc: any) => doc.cashReceivedCents ?? null,
    changeCents: (doc: any) => (doc.cashReceivedCents != null ? doc.cashReceivedCents - doc.totalCents : null),
    payments: (doc: any) => doc.payments ?? [],
    paidCents: (doc: any) => paidCents(doc),
    remainingCents: (doc: any) => (doc.paidAt ? 0 : remainingCents(doc)),
    paidUnits: (doc: any) => paidUnits(doc),
    split: (doc: any) => (doc.payments?.length && doc.split ? { mode: doc.split.mode, parts: doc.split.parts ?? null } : null),
    awaitingPayment: (doc: any) =>
      doc.serviceType === "MESA" && !doc.paidAt && !doc.completedAt && doc.status !== "CANCELADO",
  },
  OrderDiscount: {
    note: (d: any) => d.note || null,
    percent: (d: any) => d.percent ?? null,
    staffName: (d: any) => staffNameOf(d.staffId),
  },
  OrderRedemption: {
    staffName: (r: any) => staffNameOf(r.staffId),
  },
  OrderPayment: {
    at: (p: any) => new Date(p.at).toISOString(),
    cashReceivedCents: (p: any) => p.cashReceivedCents ?? null,
    changeCents: (p: any) => (p.cashReceivedCents != null ? p.cashReceivedCents - p.amountCents : null),
    units: (p: any) => p.units ?? [],
    staffName: (p: any) => staffNameOf(p.staffId),
  },
  OrderLine: {
    // Pedidos anteriores a las personalizaciones: sin opciones.
    options: (line: any) => line.options ?? [],
    isCombo: (line: any) => !!line.components?.length,
    imageUrl: async (line: any) => {
      const item = await MenuItem.findById(line.menuItemId).select("imageUrl").lean();
      return item?.imageUrl ?? null;
    },
  },
  Mutation: {
    updateStaffOrder: async (_: unknown, args: { id: string; input: StaffOrderUpdateInput }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      const order = await updateStaffOrder(args.id, args.input, staff);
      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      // El cliente ve en "Mi cuenta" sus pedidos con lo que de verdad pidio.
      if (order.customerId) await ctx.pubsub.publish(EVENTS.ORDER_STATUS_CHANGED, { orderStatusChanged: order });
      return order;
    },
    deleteOrder: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return deleteClosedOrder(args.id);
    },
    createOrder: async (
      _: unknown,
      args: { items: OrderLineRequest[]; pickupSlot?: string | null; table?: string | null },
      ctx: GraphQLContext
    ) => {
      const customerId = requireCustomer(ctx);
      // Sin cola nadie veria el pedido para prepararlo: tampoco se acepta desde la web.
      if ((await staffOnlyOrders()) || !(await orderQueueEnabled())) {
        throw new Error("Ahora mismo los pedidos se hacen con el personal del local, no desde la web");
      }
      if (args.items.length === 0) throw new Error("El pedido no puede estar vacio");

      const table = args.table?.trim() || null;
      let pickupSlot: Date;
      if (table) {
        // Pide desde el local: se sirve en su mesa ahora mismo, siempre que la tienda este abierta
        // (que no se pueda "pedir a la mesa 3" desde casa con la tienda cerrada).
        if (!CUSTOMER_TABLES.includes(table)) throw new Error("Esa mesa no existe");
        pickupSlot = new Date();
        if (pickupOutsideHoursReason(pickupSlot, await getOpeningHours())) {
          throw new Error("Ahora la tienda esta cerrada: no se pueden hacer pedidos en mesa");
        }
      } else {
        if (!args.pickupSlot) throw new Error("Elige la hora de recogida");
        pickupSlot = new Date(args.pickupSlot);
        if (Number.isNaN(pickupSlot.getTime())) throw new Error("La hora de recogida no es valida");
        if (pickupSlot.getTime() < Date.now() - PICKUP_PAST_TOLERANCE_MS) {
          throw new Error("La hora de recogida ya ha pasado: elige una hora a partir de ahora");
        }
        const closedReason = pickupOutsideHoursReason(pickupSlot, await getOpeningHours());
        if (closedReason) throw new Error(closedReason);
      }

      const { lines, totalCents } = await buildOrderLines(args.items);
      // Recogida en tienda = para llevar: lleva el recargo por empaque. En mesa, no.
      const packagingCents = table ? 0 : await packagingFeeCents();
      const order = await createWithUniqueCode({
        customerId: customerId as any,
        source: "WEB",
        // En mesa se cobra aparte, como los pedidos de mesa que toma el personal (requiresPayment).
        ...(table ? { serviceType: "MESA" as const, table } : {}),
        items: lines,
        totalCents: totalCents + packagingCents,
        packagingCents,
        takeaway: !table,
        pickupSlot,
        status: "NUEVO",
      });

      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      return order;
    },

    createStaffOrder: async (
      _: unknown,
      args: {
        input: {
          items: OrderLineRequest[];
          serviceType: ServiceType;
          table?: string | null;
          customerId?: string | null;
          note?: string | null;
          takeaway?: boolean | null;
          paymentMethod?: PaymentMethod | null;
          cashReceivedCents?: number | null;
          splitPayment?: boolean | null;
          redemption?: OrderRedemptionInput | null;
          discount?: OrderDiscountInput | null;
        };
      },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      const { input } = args;
      const table = input.table?.trim() || undefined;
      if (input.serviceType === "MESA" && !table) throw new Error("Indica el numero de mesa");
      if (input.customerId && !(await activeCustomerExists(input.customerId))) throw new Error("Cliente no encontrado");
      // Guardar y pagar: se sirvio sin pasar por la cola y se cobra ahora.
      const paidNow = !!input.paymentMethod;
      if (paidNow && !PAYMENT_METHODS.includes(input.paymentMethod!)) throw new Error("Metodo de pago no valido");
      const cashReceivedCents = checkCashReceived(input.paymentMethod, input.cashReceivedCents);
      // Guardar y dividir: se sirvio sin pasar por la cola y se cobra por partes (addOrderPayment).
      const splitNow = input.splitPayment === true;
      if (splitNow && paidNow) throw new Error("Cobra entero o divide la cuenta, no las dos");
      if (splitNow && input.serviceType !== "MESA") throw new Error("Solo los pedidos de mesa o barra se dividen");
      const servedNow = paidNow || splitNow;
      if (!servedNow && !(await orderQueueEnabled())) {
        throw new Error("La cola de pedidos esta desactivada: usa \"Guardar y pagar\"");
      }

      const { lines, totalCents } = await buildOrderLines(input.items);
      // Mesa o barra con "para llevar" marcado: se empaqueta igual que un pedido para llevar.
      const takeaway = input.serviceType === "LLEVAR" || input.takeaway === true;
      const packagingCents = takeaway ? await packagingFeeCents() : 0;
      // Lo toma el personal en el local: la recogida es ahora y no se valida contra el horario.
      const now = new Date();
      // Primero el canje; el descuento, sobre lo que queda.
      const redemption = input.redemption ? buildRedemption(input.redemption, lines, staff, now, await rewardMenuItem()) : null;
      const baseCents = totalCents + packagingCents - (redemption?.amountCents ?? 0);
      const discount = input.discount ? buildDiscount(input.discount, baseCents, staff, now) : null;
      const finalCents = baseCents - (discount?.amountCents ?? 0);
      if (cashReceivedCents !== null && cashReceivedCents < finalCents) {
        throw new Error("Lo recibido no cubre el total del pedido");
      }
      const redeems = !!redemption;
      if (redeems) {
        if (!input.customerId) throw new Error("Para canjear sellos, identifica antes al cliente");
        await assertRewardAvailable(input.customerId);
        // Que sea el dueño de la tarjeta: el codigo temporal de su cuenta (ver loyalty/redeemCode.ts).
        await checkRedeemCode(input.customerId, input.redemption?.code);
      }
      const order = await createWithUniqueCode({
        customerId: (input.customerId || null) as any,
        source: "STAFF",
        serviceType: input.serviceType,
        table: input.serviceType === "MESA" ? table : undefined,
        note: input.note?.trim() || undefined,
        createdByStaffId: staff.id as any,
        items: lines,
        totalCents: finalCents,
        packagingCents,
        ...(redemption ? { redemption } : {}),
        ...(discount ? { discount } : {}),
        takeaway,
        pickupSlot: now,
        // Guardar y pagar: creado, entregado, cobrado y cerrado en el mismo instante. Guardar y
        // dividir: creado y entregado; queda en "servidos sin cobrar" hasta la ultima parte.
        createdAt: now,
        status: servedNow ? "ENTREGADO" : "NUEVO",
        ...(splitNow ? { deliveredAt: now } : {}),
        ...(paidNow
          ? {
              deliveredAt: now,
              paidAt: now,
              paymentMethod: input.paymentMethod!,
              paidByStaffId: staff.id as any,
              ...(cashReceivedCents !== null ? { cashReceivedCents } : {}),
            }
          : {}),
      });

      // Antes del cierre: al cerrar, el producto canjeado ya no suma sello (ver loyalty/listeners.ts).
      if (redeems) {
        try {
          await redeemForOrder(input.customerId!, order._id.toString(), staff.id);
          await consumeRedeemCode(input.customerId!);
        } catch (err) {
          // Otro pedido se llevo la recompensa entretanto (ver redeemForOrder): este no se guarda.
          await Order.deleteOne({ _id: order._id });
          throw err;
        }
      }
      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      // Como al entregarlo desde la cola: sale la mercancia y, ya cobrado, se cierra (sellos y hoja).
      if (servedNow) {
        internalEvents.emit(INTERNAL_EVENTS.ORDER_DELIVERED, await buildClosedPayload(order, "ENTREGADO", now));
        if (paidNow) await tryComplete(order._id.toString(), now);
      }
      return order;
    },

    assignOrderCustomer: async (
      _: unknown,
      args: { orderId: string; customerId: string },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["barra", "gestion"]);
      if (!(await activeCustomerExists(args.customerId))) throw new Error("Cliente no encontrado");

      // Solo pedidos sin cerrar (OPEN_ORDER) y sin cliente: asi los sellos van a su cuenta al
      // cerrarlo, y no se puede "robar" un pedido que ya es de otro cliente.
      const order = await Order.findOneAndUpdate(
        { _id: args.orderId, customerId: null, ...OPEN_ORDER },
        { customerId: args.customerId, updatedAt: new Date() },
        { new: true }
      );
      if (!order) {
        const current = await Order.findById(args.orderId).select("status customerId").lean();
        if (!current) throw new Error("Pedido no encontrado");
        if (current.customerId) throw new Error("El pedido ya tiene un cliente asignado");
        throw new Error("Solo se puede asignar cliente a un pedido que no se ha cerrado ni cancelado");
      }

      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      return order;
    },

    setOrderDiscounts: async (
      _: unknown,
      args: { id: string; redemption?: OrderRedemptionInput | null; discount?: OrderDiscountInput | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      // Solo antes de cobrarlo: lo cobrado ya cuenta en la caja tal cual.
      // Ni con partes ya cobradas: cambiaria lo que le toca a cada uno.
      const unpaid: QueryFilter<OrderDoc> = { paidAt: { $exists: false }, completedAt: { $exists: false }, status: { $ne: "CANCELADO" }, ...NO_PARTIAL_PAYMENTS };
      const current = await Order.findOne({ _id: args.id, ...unpaid })
        .select("totalCents discount redemption customerId items")
        .lean();
      if (!current) {
        const order = await Order.findById(args.id).select("code status paidAt payments").lean();
        if (!order) throw new Error("Pedido no encontrado");
        if (order.status === "CANCELADO") throw new Error(`El pedido ${order.code} esta cancelado`);
        if (!order.paidAt && order.payments?.length) throw new Error("Ya hay partes cobradas: deshazlas para cambiar el descuento");
        throw new Error(`El pedido ${order.code} ya esta cobrado: no se puede cambiar el descuento`);
      }
      // Lo que vale el pedido sin canje ni descuento (el total guardado ya los lleva restados).
      const grossCents = current.totalCents + (current.discount?.amountCents ?? 0) + (current.redemption?.amountCents ?? 0);
      const now = new Date();

      // El canje que ya tenia se conserva tal cual si no cambia el producto.
      const keepRedemption =
        !!current.redemption && (args.redemption?.lineIndex ?? current.redemption.lineIndex) === current.redemption.lineIndex;
      const redemption = args.redemption
        ? keepRedemption
          ? current.redemption!
          : buildRedemption(args.redemption, current.items, staff, now, await rewardMenuItem())
        : null;
      const baseCents = grossCents - (redemption?.amountCents ?? 0);
      // El descuento que ya tenia (p. ej. al poner solo el canje) se recalcula sobre lo que queda, sin
      // volver a pasar por el tope de barra: lo comprobo quien lo aplico.
      const discount = args.discount
        ? sameDiscount(current.discount, args.discount)
          ? rebaseDiscount(current.discount!, baseCents)
          : buildDiscount(args.discount, baseCents, staff, now)
        : null;

      // Sellos: se restan antes de aplicar el canje (y se devuelven si no se aplica), y se devuelven
      // al quitarlo. Cambiar solo el producto no los toca.
      const customerId = current.customerId?.toString();
      const wasRedeemed = !!current.redemption;
      const redeems = !!redemption;
      if (redeems && !wasRedeemed) {
        if (!customerId) throw new Error("Para canjear sellos, asocia antes el pedido a un cliente");
        await assertRewardAvailable(customerId);
        await checkRedeemCode(customerId, args.redemption?.code);
        await redeemForOrder(customerId, args.id, staff.id);
      }

      const unset: Record<string, 1> = {};
      if (!redemption) unset.redemption = 1;
      if (!discount) unset.discount = 1;
      // Atomico: si entretanto se cobro o cambio el total, no se aplica sobre cifras viejas.
      const order = await Order.findOneAndUpdate(
        { _id: args.id, ...unpaid, totalCents: current.totalCents },
        {
          $set: {
            ...(redemption ? { redemption } : {}),
            ...(discount ? { discount } : {}),
            totalCents: baseCents - (discount?.amountCents ?? 0),
            updatedAt: now,
          },
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
        },
        { new: true }
      );
      if (!order) {
        if (redeems && !wasRedeemed) await refundOrderRedemption(customerId!, args.id, "Canje no aplicado: devuelto", staff.id);
        throw new Error("El pedido acaba de cambiar: vuelve a intentarlo");
      }
      // Canje hecho: el codigo ya no vale para otro.
      if (redeems && !wasRedeemed) await consumeRedeemCode(customerId!);
      if (wasRedeemed && !redeems && customerId) {
        await refundOrderRedemption(customerId, args.id, "Canje quitado: sellos devueltos", staff.id);
      }

      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      return order;
    },

    markOrderPaid: async (
      _: unknown,
      args: { id: string; method: PaymentMethod; cashReceivedCents?: number | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      if (!PAYMENT_METHODS.includes(args.method)) throw new Error("Metodo de pago no valido");
      const cashReceivedCents = checkCashReceived(args.method, args.cashReceivedCents);

      // Atomico, como setOrderStatus: si dos personas cobran a la vez, solo una lo consigue. Lo
      // recibido tiene que cubrir el total en ese mismo instante (por si entretanto cambio el descuento).
      const now = new Date();
      const order = await Order.findOneAndUpdate(
        {
          _id: args.id,
          serviceType: "MESA",
          paidAt: { $exists: false },
          status: { $ne: "CANCELADO" },
          ...NO_PARTIAL_PAYMENTS,
          ...(cashReceivedCents !== null ? { totalCents: { $lte: cashReceivedCents } } : {}),
        },
        {
          $set: {
            paidAt: now,
            paymentMethod: args.method,
            paidByStaffId: staff.id,
            updatedAt: now,
            ...(cashReceivedCents !== null ? { cashReceivedCents } : {}),
          },
        },
        { new: true }
      );
      if (!order) {
        const current = await Order.findById(args.id).select("code serviceType paidAt status totalCents payments").lean();
        if (!current) throw new Error("Pedido no encontrado");
        if (current.serviceType !== "MESA") throw new Error("Solo los pedidos de mesa o barra se cobran aparte");
        if (current.paidAt) throw new Error(`El pedido ${current.code} ya esta cobrado`);
        if (current.status === "CANCELADO") throw new Error(`El pedido ${current.code} esta cancelado`);
        if (current.payments?.length) throw new Error("La cuenta se esta cobrando por partes: cobra lo que falta como una parte mas");
        throw new Error("Lo recibido no cubre el total del pedido");
      }

      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      await tryComplete(order._id.toString());
      return order;
    },

    addOrderPayment: async (
      _: unknown,
      args: {
        id: string;
        method: PaymentMethod;
        cashReceivedCents?: number | null;
        units?: { lineIndex: number; quantity: number }[] | null;
        parts?: number | null;
        amountCents?: number | null;
      },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      if (!PAYMENT_METHODS.includes(args.method)) throw new Error("Metodo de pago no valido");
      const cashReceivedCents = checkCashReceived(args.method, args.cashReceivedCents);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Pedido no encontrado");

      const current = await Order.findById(args.id).select("code serviceType paidAt status totalCents items redemption payments split").lean();
      if (!current) throw new Error("Pedido no encontrado");
      if (current.serviceType !== "MESA") throw new Error("Solo los pedidos de mesa o barra se cobran por partes");
      if (current.paidAt) throw new Error(`El pedido ${current.code} ya esta cobrado`);
      if (current.status === "CANCELADO") throw new Error(`El pedido ${current.code} esta cancelado`);

      const { amountCents, completes, mode } = nextPartAmount(current, args);
      if (cashReceivedCents !== null && cashReceivedCents < amountCents) throw new Error("Lo recibido no cubre esta parte");

      const now = new Date();
      const done = current.payments?.length ?? 0;
      const payment = {
        amountCents,
        method: args.method,
        staffId: staff.id,
        at: now,
        ...(cashReceivedCents !== null ? { cashReceivedCents } : {}),
        ...(mode === "PRODUCTOS" ? { units: args.units!.map((u) => ({ lineIndex: u.lineIndex, quantity: u.quantity })) } : {}),
      };
      // Con la ultima parte queda cobrado, como con markOrderPaid; el metodo, si todas usaron el mismo.
      const methods = new Set([...(current.payments ?? []).map((p) => p.method), args.method]);
      // Atomico: solo si nadie cobro otra parte ni cambio el total entretanto (las cifras serian viejas).
      const order = await Order.findOneAndUpdate(
        {
          _id: args.id,
          paidAt: { $exists: false },
          status: { $ne: "CANCELADO" },
          totalCents: current.totalCents,
          ...(done ? { payments: { $size: done } } : NO_PARTIAL_PAYMENTS),
        },
        {
          $push: { payments: payment },
          $set: {
            split: { mode, ...(mode === "IGUALES" ? { parts: args.parts! } : {}) },
            updatedAt: now,
            ...(completes ? { paidAt: now, paidByStaffId: staff.id, ...(methods.size === 1 ? { paymentMethod: args.method } : {}) } : {}),
          },
        },
        { new: true }
      );
      if (!order) throw new Error("El pedido acaba de cambiar: vuelve a intentarlo");

      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      if (completes) await tryComplete(order._id.toString());
      return order;
    },

    undoOrderPayment: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Pedido no encontrado");
      const current = await Order.findById(args.id).select("code paidAt payments").lean();
      if (!current) throw new Error("Pedido no encontrado");
      if (current.paidAt) throw new Error(`El pedido ${current.code} ya esta cobrado entero`);
      const done = current.payments?.length ?? 0;
      if (!done) throw new Error("No hay ninguna parte cobrada");

      // La ultima; al quitar la unica, la cuenta deja de estar dividida.
      const order = await Order.findOneAndUpdate(
        { _id: args.id, paidAt: { $exists: false }, payments: { $size: done } },
        done === 1
          ? { $unset: { payments: 1, split: 1 }, $set: { updatedAt: new Date() } }
          : { $pop: { payments: 1 }, $set: { updatedAt: new Date() } },
        { new: true }
      );
      if (!order) throw new Error("El pedido acaba de cambiar: vuelve a intentarlo");
      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      return order;
    },

    setOrderStatus: async (
      _: unknown,
      args: { id: string; status: OrderStatus; paymentMethod?: PaymentMethod | null; cashReceivedCents?: number | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      // Cobro al entregar (pedidos para llevar o web): el metodo se guarda en el mismo update.
      const paidOnDelivery = !!args.paymentMethod;
      if (paidOnDelivery && (args.status !== "ENTREGADO" || !PAYMENT_METHODS.includes(args.paymentMethod!))) {
        throw new Error("El metodo de pago solo se indica al entregar un pedido que no es de mesa");
      }
      const cashReceivedCents = checkCashReceived(args.paymentMethod, args.cashReceivedCents);

      // La comprobacion del estado de origen va dentro del propio update: si dos personas
      // actuan a la vez sobre el mismo pedido, solo una lo consigue (y solo se emite un evento,
      // asi que no se suman sellos dos veces ni se exporta dos veces).
      const now = new Date();
      const filter: Record<string, unknown> = { _id: args.id, status: { $in: ALLOWED_FROM[args.status] } };
      if (args.status === "CANCELADO") {
        // Ademas de lo activo, lo servido en mesa sin cobrar (p. ej. se fue sin pagar).
        delete filter.status;
        filter.$or = [{ status: { $in: ALLOWED_FROM.CANCELADO } }, AWAITING_PAYMENT];
        // Con partes cobradas ese dinero ya esta en la caja: primero hay que deshacerlas.
        Object.assign(filter, NO_PARTIAL_PAYMENTS);
      }
      // Los de mesa se cobran aparte (markOrderPaid), antes o despues de entregar; los demas se
      // cobran al entregarlos, asi que sin metodo solo se sirve uno de mesa. Va en el filtro: si la
      // pantalla aun no se entero de que el pedido paso de mesa a llevar, no se cierra sin cobrar.
      if (paidOnDelivery) filter.serviceType = { $ne: "MESA" };
      else if (args.status === "ENTREGADO") filter.serviceType = "MESA";
      if (cashReceivedCents !== null) filter.totalCents = { $lte: cashReceivedCents };
      const order = await Order.findOneAndUpdate(
        filter,
        // findOneAndUpdate no pasa por el hook pre("save"): updatedAt se fija aqui a mano.
        {
          $set: {
            status: args.status,
            updatedAt: now,
            ...(args.status === "ENTREGADO" ? { deliveredAt: now } : {}),
            ...(paidOnDelivery ? { paidAt: now, paymentMethod: args.paymentMethod, paidByStaffId: staff.id } : {}),
            ...(cashReceivedCents !== null ? { cashReceivedCents } : {}),
          },
          $push: { statusHistory: { status: args.status, at: now, staffId: staff.id } },
        },
        { new: true }
      );
      if (!order) {
        const current = await Order.findById(args.id).select("status code serviceType totalCents payments").lean();
        if (!current) throw new Error("Pedido no encontrado");
        if (args.status === "CANCELADO" && current.payments?.length) {
          throw new Error(`El pedido ${current.code} tiene partes cobradas: deshazlas antes de cancelarlo`);
        }
        if (paidOnDelivery && current.serviceType === "MESA") {
          throw new Error(`El pedido ${current.code} es de mesa: se cobra aparte`);
        }
        if (args.status === "ENTREGADO" && !paidOnDelivery && current.serviceType !== "MESA" && ALLOWED_FROM.ENTREGADO.includes(current.status)) {
          throw new Error(`El pedido ${current.code} es para llevar: elige cómo se cobra al servirlo`);
        }
        if (cashReceivedCents !== null && current.totalCents > cashReceivedCents && ALLOWED_FROM[args.status].includes(current.status)) {
          throw new Error("Lo recibido no cubre el total del pedido");
        }
        throw new Error(
          `El pedido ${current.code} esta "${STATUS_LABELS[current.status]}" y no puede pasar a "${STATUS_LABELS[args.status]}"`
        );
      }

      await ctx.pubsub.publish(EVENTS.ORDER_QUEUE_UPDATED, { orderQueueUpdated: order });
      await ctx.pubsub.publish(EVENTS.ORDER_STATUS_CHANGED, { orderStatusChanged: order });

      // Inventario, fidelizacion y la exportacion a Google Sheets escuchan estos eventos por su
      // cuenta: "orders" no conoce ni importa nada de esos modulos. Al entregar sale la mercancia
      // (inventario); los sellos y la hoja esperan al cierre, que en mesa exige ademas el cobro.
      if (args.status === "ENTREGADO") {
        const payload = await buildClosedPayload(order, "ENTREGADO", now);
        internalEvents.emit(INTERNAL_EVENTS.ORDER_DELIVERED, payload);
        await tryComplete(order._id.toString());
      } else if (args.status === "CANCELADO") {
        const payload = await buildClosedPayload(order, "CANCELADO", order.updatedAt);
        internalEvents.emit(INTERNAL_EVENTS.ORDER_CANCELLED, payload);
      }

      return order;
    },
  },
  Subscription: {
    orderQueueUpdated: {
      subscribe: withFilter(
        (_: unknown, __: unknown, ctx: GraphQLContext) => {
          requireStaff(ctx, ["barra", "gestion"]);
          return ctx.pubsub.asyncIterator(EVENTS.ORDER_QUEUE_UPDATED);
        },
        // La cola lleva nombres de clientes: si la sesion dejo de valer, deja de recibirla.
        (_payload, _variables, ctx: GraphQLContext) => wsSessionStillValid(ctx)
      ),
    },
    orderStatusChanged: {
      subscribe: withFilter(
        (_: unknown, __: unknown, ctx: GraphQLContext) => {
          requireCustomer(ctx);
          return ctx.pubsub.asyncIterator(EVENTS.ORDER_STATUS_CHANGED);
        },
        // Solo llegan los pedidos del cliente autenticado (se filtra por el token, no por un
        // argumento que el cliente podria falsear).
        async (payload, _variables, ctx: GraphQLContext) =>
          !!payload.orderStatusChanged.customerId &&
          payload.orderStatusChanged.customerId.toString() === ctx.customerId &&
          (await wsSessionStillValid(ctx))
      ),
    },
  },
};
