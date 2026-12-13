import { randomInt } from "crypto";
import { Schema, model, Types, type QueryFilter } from "mongoose";

export type OrderStatus = "NUEVO" | "EN_PREPARACION" | "LISTO" | "ENTREGADO" | "CANCELADO";

/**
 * Desde que estados se puede llegar a cada uno. El flujo es lineal
 * (NUEVO -> EN_PREPARACION -> LISTO -> ENTREGADO), se puede cancelar mientras el pedido
 * este activo, y ENTREGADO y CANCELADO son finales: no se sale de ellos.
 */
// Se puede volver un paso atras mientras el pedido no se ha entregado (p. ej. se marco listo por
// error). Desde ENTREGADO no: la entrega ya desconto el inventario y puede haber cerrado el pedido.
// La cola del personal ya solo usa Nuevo -> Servido (ENTREGADO) -> cobrado: se entrega directamente
// desde cualquier estado activo. EN_PREPARACION y LISTO se conservan (desactivados en la cola) por
// los pedidos antiguos y por si se vuelven a usar.
export const ALLOWED_FROM: Record<OrderStatus, OrderStatus[]> = {
  NUEVO: ["EN_PREPARACION"],
  EN_PREPARACION: ["NUEVO", "LISTO"],
  LISTO: ["EN_PREPARACION"],
  ENTREGADO: ["NUEVO", "EN_PREPARACION", "LISTO"],
  CANCELADO: ["NUEVO", "EN_PREPARACION", "LISTO"],
};

export const STATUS_LABELS: Record<OrderStatus, string> = {
  NUEVO: "nuevo",
  EN_PREPARACION: "en preparacion",
  LISTO: "listo",
  ENTREGADO: "entregado",
  CANCELADO: "cancelado",
};

/** Personalizacion elegida (snapshot, como el nombre y el precio del producto). */
export interface OrderLineOptionDoc {
  groupId: Types.ObjectId;
  groupName: string;
  optionId: Types.ObjectId;
  name: string;
  priceDeltaCents: number;
  // La que lleva el producto por defecto: en la cola solo se destacan las que no lo son.
  isDefault: boolean;
  // La opcion por defecto del grupo en ese producto (la de su receta): el inventario la cambia
  // por la elegida. Vacio en pedidos anteriores a este campo o si el grupo no tiene defecto.
  defaultOptionId?: Types.ObjectId | null;
  // Combo: la parte (o partes) a la que va (la Leche del Cappuccino): el inventario la aplica a su receta.
  comboPartIds?: Types.ObjectId[];
}

export interface OrderLineDoc {
  menuItemId: Types.ObjectId;
  name: string; // snapshot: si el precio de la carta cambia despues, el pedido no se altera
  priceCents: number; // precio por unidad, suplementos de las opciones incluidos
  // Pedido con una oferta por franja en marcha: el precio sin ella y el nombre de la oferta.
  regularPriceCents?: number;
  offerName?: string;
  quantity: number;
  options: OrderLineOptionDoc[];
  // Combo: los productos que lleva cada unidad (los fijos y los elegidos), para el inventario.
  components?: OrderLineComponentDoc[];
}

export interface OrderLineComponentDoc {
  menuItemId: Types.ObjectId;
  name: string;
  quantity: number;
}

export type OrderSource = "WEB" | "STAFF";
export type ServiceType = "MESA" | "LLEVAR";
export type PaymentMethod = "EFECTIVO" | "TARJETA" | "TRANSFERENCIA";
export const PAYMENT_METHODS: PaymentMethod[] = ["EFECTIVO", "TARJETA", "TRANSFERENCIA"];

/**
 * Cobro: en mesa y barra (serviceType MESA) se sirve y se cobra por separado, en cualquier orden,
 * y el pedido solo se cierra (completedAt) cuando esta entregado Y cobrado. En los pedidos web y
 * para llevar se entrega y se cobra a la vez, asi que se cierran al entregar.
 */
/** Valor de `table` para la barra: se sirve como en mesa, pero sin numero. */
export const BAR_TABLE = "Barra";
/** Donde puede sentarse un cliente que pide desde el local: las 6 mesas y la barra. */
export const CUSTOMER_TABLES = ["1", "2", "3", "4", "5", "6", BAR_TABLE];

/** Tope de lo recibido en efectivo: evita un cero de mas al teclearlo. */
export const MAX_CASH_RECEIVED_CENTS = 10_000_000;

/**
 * Lo recibido en efectivo, si se indica: solo con EFECTIVO, en pesos enteros y sin pasar del tope.
 * Que cubra el total se comprueba al guardar (el total puede cambiar hasta ese momento).
 */
export function checkCashReceived(method: PaymentMethod | null | undefined, cashReceivedCents: number | null | undefined) {
  if (cashReceivedCents === null || cashReceivedCents === undefined) return null;
  if (method !== "EFECTIVO") throw new Error("Lo recibido solo se indica al cobrar en efectivo");
  if (!Number.isInteger(cashReceivedCents) || cashReceivedCents < 0 || cashReceivedCents > MAX_CASH_RECEIVED_CENTS) {
    throw new Error("La cantidad recibida no es valida");
  }
  return cashReceivedCents;
}

export function requiresPayment(order: Pick<OrderDoc, "serviceType">) {
  return order.serviceType === "MESA";
}

/** Por que se rebaja un pedido: se pide siempre, para que el cierre de caja explique cada descuento. */
// CANJE: el canje de sellos. No es un motivo que se elija (va aparte, en order.redemption), pero
// cuenta como tal en el cierre de caja y en los pedidos de antes de separarlo (backfillRedemptions).
export type DiscountReason = "CANJE" | "INVITACION" | "PERSONAL" | "ERROR" | "HABITUAL" | "OTRO";
export const DISCOUNT_REASONS: DiscountReason[] = ["CANJE", "INVITACION", "PERSONAL", "ERROR", "HABITUAL", "OTRO"];
export const DISCOUNT_REASON_LABELS: Record<DiscountReason, string> = {
  CANJE: "Canje de sellos",
  INVITACION: "Invitación de la casa",
  PERSONAL: "Consumo del personal",
  ERROR: "Producto defectuoso o error",
  HABITUAL: "Cliente habitual",
  OTRO: "Otro",
};

/**
 * Rebaja sobre el pedido (productos + empaque). amountCents es lo que se resta, ya calculado;
 * percent solo se guarda si se pidio en porcentaje. Quien lo aplico y cuando, como en el cobro.
 */
export interface OrderDiscountDoc {
  percent?: number | null;
  amountCents: number;
  reason: DiscountReason;
  note?: string;
  // Solo en los canjes de antes de backfillRedemptions.
  lineIndex?: number | null;
  staffId: Types.ObjectId;
  at: Date;
}

/**
 * Canje de sellos: una unidad de la linea lineIndex sale gratis (amountCents, su precio). Va aparte
 * del descuento para poder llevar los dos; el descuento se calcula sobre lo que queda tras el canje.
 */
export interface OrderRedemptionDoc {
  lineIndex: number;
  name: string;
  amountCents: number;
  staffId: Types.ObjectId;
  at: Date;
}

/** Un cambio de estado: cuando y, si lo hizo el personal, quien (el NUEVO de un pedido web no lo tiene). */
export interface OrderStatusChangeDoc {
  status: OrderStatus;
  at: Date;
  staffId?: Types.ObjectId;
}

/** Unidades de una linea que paga una persona al dividir por productos. */
export interface OrderPaymentUnitsDoc {
  lineIndex: number;
  quantity: number;
}

/**
 * Una parte de un cobro dividido (ver orders/split.ts): cada persona paga lo suyo con su metodo.
 * El pedido queda cobrado (paidAt) cuando las partes suman el total.
 */
export interface OrderPaymentDoc {
  amountCents: number;
  method: PaymentMethod;
  // Solo en efectivo: lo que entrego esa persona (el cambio es la diferencia con amountCents).
  cashReceivedCents?: number;
  // Solo al dividir por productos: lo que paga.
  units?: OrderPaymentUnitsDoc[];
  staffId: Types.ObjectId;
  at: Date;
}

export type SplitMode = "PRODUCTOS" | "IGUALES" | "LIBRE";
/** Como se esta dividiendo la cuenta; se fija con la primera parte y se quita al deshacerlas todas. */
export interface OrderSplitDoc {
  mode: SplitMode;
  // Solo a partes iguales: entre cuantas personas.
  parts?: number;
}

export interface OrderDoc {
  _id: Types.ObjectId;
  code: string; // codigo corto y unico para identificar el pedido en el mostrador
  // Sin cliente: pedido tomado por el personal a alguien sin cuenta (se puede asignar despues).
  customerId?: Types.ObjectId | null;
  source: OrderSource;
  // En mesa (con su numero, o "Barra") o para llevar. Sin valor: pedido web para recoger.
  serviceType?: ServiceType;
  table?: string;
  note?: string;
  createdByStaffId?: Types.ObjectId;
  items: OrderLineDoc[];
  // Lo que se cobra: productos + recargo por empaque (packagingCents, solo en pedidos para
  // llevar) - canje de sellos (redemption.amountCents) - descuento (discount.amountCents).
  totalCents: number;
  redemption?: OrderRedemptionDoc | null;
  discount?: OrderDiscountDoc | null;
  packagingCents?: number;
  // Va empaquetado. Sin valor (pedidos anteriores): para llevar o web de recogida (ver isTakeaway).
  takeaway?: boolean;
  pickupSlot: Date;
  status: OrderStatus;
  // Todos los cambios de estado en orden, empezando por el NUEVO de la creacion.
  statusHistory: OrderStatusChangeDoc[];
  deliveredAt?: Date;
  paidAt?: Date;
  paymentMethod?: PaymentMethod;
  // Solo en efectivo, si se anoto en el modal de cobro: lo que entrego el cliente (el cambio es la
  // diferencia con totalCents). Para el tiquet y para reimprimirlo con las mismas cifras.
  cashReceivedCents?: number;
  paidByStaffId?: Types.ObjectId;
  // Cobro dividido: las partes cobradas. Con ellas, paymentMethod solo se guarda si todas usaron el
  // mismo metodo, paidByStaffId es quien cobro la ultima y cashReceivedCents no se usa.
  payments?: OrderPaymentDoc[];
  split?: OrderSplitDoc | null;
  // Cierre: entregado y, si es de mesa, cobrado. Es lo que suma sellos y escribe la fila en la hoja.
  completedAt?: Date;
  // Ultima modificacion de productos, mesa o nota antes de cobrarlo (ver orders/update.ts).
  editedAt?: Date;
  editedByStaffId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const orderLineOptionSchema = new Schema<OrderLineOptionDoc>(
  {
    groupId: { type: Schema.Types.ObjectId, required: true },
    groupName: { type: String, required: true },
    optionId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    priceDeltaCents: { type: Number, required: true, min: 0 },
    isDefault: { type: Boolean, required: true },
    defaultOptionId: { type: Schema.Types.ObjectId },
    comboPartIds: { type: [Schema.Types.ObjectId], default: undefined },
  },
  { _id: false }
);

const orderDiscountSchema = new Schema<OrderDiscountDoc>(
  {
    percent: { type: Number, min: 1, max: 100 },
    amountCents: { type: Number, required: true, min: 1 },
    reason: { type: String, enum: DISCOUNT_REASONS, required: true },
    note: { type: String, trim: true, maxlength: 120 },
    lineIndex: { type: Number, min: 0 },
    staffId: { type: Schema.Types.ObjectId, ref: "StaffUser", required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const orderRedemptionSchema = new Schema<OrderRedemptionDoc>(
  {
    lineIndex: { type: Number, required: true, min: 0 },
    name: { type: String, required: true },
    amountCents: { type: Number, required: true, min: 1 },
    staffId: { type: Schema.Types.ObjectId, ref: "StaffUser", required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const orderStatusChangeSchema = new Schema<OrderStatusChangeDoc>(
  {
    status: { type: String, enum: ["NUEVO", "EN_PREPARACION", "LISTO", "ENTREGADO", "CANCELADO"], required: true },
    at: { type: Date, required: true },
    staffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  },
  { _id: false }
);

const orderPaymentSchema = new Schema<OrderPaymentDoc>(
  {
    amountCents: { type: Number, required: true, min: 1 },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    cashReceivedCents: { type: Number, min: 0 },
    units: {
      type: [new Schema<OrderPaymentUnitsDoc>({ lineIndex: { type: Number, required: true, min: 0 }, quantity: { type: Number, required: true, min: 1 } }, { _id: false })],
      default: undefined,
    },
    staffId: { type: Schema.Types.ObjectId, ref: "StaffUser", required: true },
    at: { type: Date, required: true },
  },
  { _id: false }
);

const orderLineSchema = new Schema<OrderLineDoc>(
  {
    menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", required: true },
    name: { type: String, required: true },
    priceCents: { type: Number, required: true },
    regularPriceCents: { type: Number },
    offerName: { type: String },
    quantity: { type: Number, required: true, min: 1 },
    options: { type: [orderLineOptionSchema], default: [] },
    components: {
      type: [
        new Schema<OrderLineComponentDoc>(
          {
            menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", required: true },
            name: { type: String, required: true },
            quantity: { type: Number, required: true, min: 1 },
          },
          { _id: false }
        ),
      ],
      default: undefined,
    },
  },
  { _id: false }
);

const orderSchema = new Schema<OrderDoc>({
  // sparse: los pedidos anteriores a este campo no lo tienen hasta que corre backfillOrderCodes
  code: { type: String, unique: true, sparse: true },
  customerId: { type: Schema.Types.ObjectId, ref: "User" },
  source: { type: String, enum: ["WEB", "STAFF"], default: "WEB" },
  serviceType: { type: String, enum: ["MESA", "LLEVAR"] },
  table: { type: String, trim: true, maxlength: 20 },
  note: { type: String, trim: true, maxlength: 200 },
  createdByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  items: { type: [orderLineSchema], required: true, validate: (v: unknown[]) => v.length > 0 },
  totalCents: { type: Number, required: true, min: 0 },
  packagingCents: { type: Number, default: 0, min: 0 },
  redemption: { type: orderRedemptionSchema, default: undefined },
  discount: { type: orderDiscountSchema, default: undefined },
  takeaway: { type: Boolean },
  pickupSlot: { type: Date, required: true },
  status: {
    type: String,
    enum: ["NUEVO", "EN_PREPARACION", "LISTO", "ENTREGADO", "CANCELADO"],
    default: "NUEVO",
  },
  statusHistory: { type: [orderStatusChangeSchema], default: [] },
  deliveredAt: { type: Date },
  paidAt: { type: Date },
  paymentMethod: { type: String, enum: PAYMENT_METHODS },
  cashReceivedCents: { type: Number, min: 0 },
  paidByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  payments: { type: [orderPaymentSchema], default: undefined },
  split: {
    type: new Schema<OrderSplitDoc>({ mode: { type: String, enum: ["PRODUCTOS", "IGUALES", "LIBRE"], required: true }, parts: { type: Number, min: 2 } }, { _id: false }),
    default: undefined,
  },
  completedAt: { type: Date },
  editedAt: { type: Date },
  editedByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  createdAt: { type: Date, default: () => new Date() },
  updatedAt: { type: Date, default: () => new Date() },
});

// Historial de un cliente (Mis pedidos, ficha de cliente en el panel).
orderSchema.index({ customerId: 1, createdAt: -1 });

orderSchema.pre("save", function () {
  // Al crearlo, el mismo instante que createdAt (guardar y pagar fija todos sus pasos a uno solo).
  this.updatedAt = this.isNew ? this.createdAt : new Date();
});

export const Order = model<OrderDoc>("Order", orderSchema);

// Sin 0/O ni 1/I/L para que se pueda dictar y leer sin confusiones.
const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
const CODE_LENGTH = 6;

export function generateOrderCode() {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `P-${code}`;
}

export function isDuplicateCodeError(err: any) {
  return err?.code === 11000 && !!err?.keyPattern?.code;
}

/** Asigna codigo a los pedidos creados antes de que existiera el campo. Idempotente. */
export async function backfillOrderCodes() {
  const pending = await Order.find({ code: { $exists: false } }).select("_id").lean();
  for (const { _id } of pending) {
    for (;;) {
      try {
        await Order.updateOne({ _id, code: { $exists: false } }, { $set: { code: generateOrderCode() } });
        break;
      } catch (err) {
        if (!isDuplicateCodeError(err)) throw err;
      }
    }
  }
  if (pending.length) console.log(`[orders] codigo asignado a ${pending.length} pedidos existentes`);
}

/** Desde aqui existe el cobro aparte en mesa (commit 31c8de7, 2026-09-24). */
const PAYMENT_TRACKING_SINCE = new Date("2026-09-24T00:00:00Z");

/**
 * Los pedidos entregados antes de que existiera el cobro se dan por cerrados (y su entrega, en
 * updatedAt): asi no aparecen de golpe como "por cobrar" en la cola. Idempotente.
 * Solo los de antes del cobro: corre en cada arranque (cada despliegue) y, sin ese limite, cerraba
 * los de mesa servidos y aun sin cobrar, que desaparecian de la cola sin pago.
 */
// updatePipeline: mongoose 9 rechaza las actualizaciones con pipeline (array) si no se piden asi.
export async function backfillCompletedOrders() {
  const filter: QueryFilter<OrderDoc> = { status: "ENTREGADO", completedAt: { $exists: false }, createdAt: { $lt: PAYMENT_TRACKING_SINCE } };
  const result = await Order.updateMany(filter, [
    { $set: { completedAt: "$updatedAt", deliveredAt: { $ifNull: ["$deliveredAt", "$updatedAt"] } } },
  ], { updatePipeline: true });
  if (result.modifiedCount) console.log(`[orders] ${result.modifiedCount} pedidos entregados marcados como cerrados`);
}

/**
 * Historial para los pedidos anteriores a statusHistory, con lo unico que se sabe de ellos: la
 * creacion, la entrega (deliveredAt) y la cancelacion (su ultimo cambio, updatedAt). Los pasos
 * intermedios (en preparacion, listo) no se guardaban y quedan fuera. Idempotente.
 */
export async function backfillStatusHistory() {
  const result = await Order.updateMany({ statusHistory: { $exists: false } }, [
    {
      $set: {
        statusHistory: {
          $concatArrays: [
            [{ status: "NUEVO", at: "$createdAt", staffId: "$createdByStaffId" }],
            {
              $switch: {
                branches: [
                  { case: { $eq: ["$status", "ENTREGADO"] }, then: [{ status: "ENTREGADO", at: { $ifNull: ["$deliveredAt", "$updatedAt"] } }] },
                  { case: { $eq: ["$status", "CANCELADO"] }, then: [{ status: "CANCELADO", at: "$updatedAt" }] },
                ],
                default: [],
              },
            },
          ],
        },
      },
    },
  ], { updatePipeline: true });
  if (result.modifiedCount) console.log(`[orders] historial de estados reconstruido en ${result.modifiedCount} pedidos`);
}

/**
 * Los canjes de sellos guardados como descuento (motivo CANJE, antes de que el canje fuera aparte)
 * pasan a order.redemption. El total no cambia: el importe es el mismo. Idempotente.
 */
export async function backfillRedemptions() {
  const result = await Order.updateMany({ "discount.reason": "CANJE" }, [
    {
      $set: {
        redemption: {
          lineIndex: { $ifNull: ["$discount.lineIndex", 0] },
          name: { $ifNull: ["$discount.note", "Canje de sellos"] },
          amountCents: "$discount.amountCents",
          staffId: "$discount.staffId",
          at: "$discount.at",
        },
      },
    },
    { $unset: "discount" },
  ], { updatePipeline: true });
  if (result.modifiedCount) console.log(`[orders] ${result.modifiedCount} canjes de sellos pasados a su propio campo`);
}

/** Va empaquetado: lo marcado al crearlo o, en pedidos anteriores, "para llevar" o web sin mesa. */
const ACTIVE_STATUSES: OrderStatus[] = ["NUEVO", "EN_PREPARACION", "LISTO"];
// De mesa o barra, ya servido pero sin cobrar: sigue en la cola, en "Por cobrar".
/** Sin partes cobradas (filtro): modificar, descontar, cancelar o cobrar entero solo asi. */
export const NO_PARTIAL_PAYMENTS: QueryFilter<OrderDoc> = { "payments.0": { $exists: false } };

export const AWAITING_PAYMENT: QueryFilter<OrderDoc> = {
  status: "ENTREGADO",
  serviceType: "MESA",
  paidAt: { $exists: false },
  completedAt: { $exists: false },
};
/** Lo que esta en la cola: activo o servido en mesa sin cobrar. */
export const OPEN_ORDER: QueryFilter<OrderDoc> = { $or: [{ status: { $in: ACTIVE_STATUSES } }, AWAITING_PAYMENT] };

export function isTakeaway(order: Pick<OrderDoc, "takeaway" | "serviceType">) {
  return order.takeaway ?? (order.serviceType ? order.serviceType === "LLEVAR" : true);
}
