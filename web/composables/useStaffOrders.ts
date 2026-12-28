import { gql } from "graphql-tag";
import { logSubscriptionError } from "./useSubscriptionErrorLog";
import type { ComputedRef, Ref } from "vue";
import { playNewOrderChime } from "./useOrderChime";
import { useOrderNotifications } from "./useOrderNotifications";
import { tableLabel } from "./useTables";

export type PaymentMethod = "EFECTIVO" | "TARJETA" | "TRANSFERENCIA";
export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  EFECTIVO: "Efectivo",
  TARJETA: "Tarjeta",
  TRANSFERENCIA: "Transferencia",
};
/** Metodos con los que se puede cobrar ahora (de momento sin tarjeta). Las etiquetas siguen
 * todas: los pedidos ya cobrados con tarjeta se muestran igual en la cola, el historial y la caja. */
export const PAYMENT_OPTIONS: PaymentMethod[] = ["EFECTIVO", "TRANSFERENCIA"];

/** Motivo de un descuento: siempre se pide, para que el cierre de caja explique cada rebaja. */
export type DiscountReason = "CANJE" | "INVITACION" | "PERSONAL" | "ERROR" | "HABITUAL" | "OTRO";
export const DISCOUNT_REASON_LABELS: Record<DiscountReason, string> = {
  CANJE: "Canje de sellos",
  INVITACION: "Invitación de la casa",
  PERSONAL: "Consumo del personal",
  ERROR: "Producto defectuoso o error",
  HABITUAL: "Cliente habitual",
  OTRO: "Otro",
};
/** Barra puede rebajar hasta este porcentaje del pedido; gestion, sin limite (la API lo comprueba igual). */
export const BARRA_MAX_DISCOUNT_PERCENT = 20;

/**
 * Descuento en porcentaje o en pesos (uno de los dos), con su motivo. "Otro" pide una nota.
 * Se calcula sobre lo que queda tras el canje de sellos. El motivo nunca es CANJE: el canje va aparte.
 */
export interface DiscountInput {
  percent: number | null;
  amountCents: number | null;
  reason: DiscountReason;
  note: string | null;
}

/** El descuento que ya tiene un pedido, tal como se envia (con porcentaje, el importe lo recalcula la API). */
export function discountInputOf(d?: { percent?: number | null; amountCents: number; reason: DiscountReason; note?: string | null } | null): DiscountInput | null {
  return d ? { percent: d.percent ?? null, amountCents: d.percent ? null : d.amountCents, reason: d.reason, note: d.note ?? null } : null;
}

/** Canje de sellos: sale gratis una unidad de la linea lineIndex; la API resta los sellos al cliente. */
export interface RedemptionInput {
  lineIndex: number | null;
  /** Codigo de canje temporal de la cuenta del cliente: la API lo exige al canjear de nuevo. */
  code?: string | null;
}

/** Lo que se fija de una vez en un pedido: canje y descuento (null: sin el). */
export interface OrderDiscounts {
  redemption: RedemptionInput | null;
  discount: DiscountInput | null;
}

/** Linea de un pedido, para elegir el producto del canje (priceCents: por unidad, con suplementos). */
export interface DiscountLine {
  menuItemId?: string;
  name: string;
  priceCents: number;
  quantity: number;
}

/** Lo que se resta de un pedido de `baseCents` (productos + empaque - canje), redondeado como en la API. */
export function discountAmount(d: Pick<DiscountInput, "percent" | "amountCents">, baseCents: number) {
  return d.percent !== null ? Math.round((baseCents * d.percent) / 100) : d.amountCents ?? 0;
}

/** Lo que resta el canje: el precio de una unidad de esa linea, con sus suplementos. */
export function redemptionAmount(r: RedemptionInput, lines: DiscountLine[]) {
  return lines[r.lineIndex ?? -1]?.priceCents ?? 0;
}

/** Por que no se puede aplicar ese canje (o null). Que el cliente tenga sellos lo mira la API. */
export function redemptionProblem(r: RedemptionInput, lines: DiscountLine[], allowed: (i: number) => boolean = () => true, rewardName?: string | null) {
  if (rewardName && !lines.some((_, i) => allowed(i))) return `El canje es ${rewardName}: añádelo al pedido para canjearlo`;
  if (!lines[r.lineIndex ?? -1]) return "Elige el producto que se canjea";
  if (!allowed(r.lineIndex!)) return `El canje es ${rewardName ?? "otro producto"}: elige esa línea`;
  if (redemptionAmount(r, lines) < 1) return "Ese producto ya es gratis: elige otro";
  return null;
}

/** Por que no se puede aplicar ese descuento (o null): las mismas reglas que la API. */
export function discountProblem(d: DiscountInput, grossCents: number, role: string | undefined) {
  const amount = discountAmount(d, grossCents);
  if (amount < 1) return "Indica cuánto se descuenta";
  if (amount > grossCents) return "El descuento no puede ser mayor que el pedido";
  if (d.reason === "OTRO" && !d.note?.trim()) return "Explica el motivo del descuento";
  if (role !== "gestion" && amount * 100 > grossCents * BARRA_MAX_DISCOUNT_PERCENT) {
    return `Desde barra, hasta el ${BARRA_MAX_DISCOUNT_PERCENT} % del pedido: para más, pide a gestión`;
  }
  return null;
}

/** Una parte de una cuenta dividida (Order.payments). */
export interface OrderPayment {
  amountCents: number;
  method: PaymentMethod;
  cashReceivedCents?: number | null;
  changeCents?: number | null;
  units: { lineIndex: number; quantity: number }[];
  staffName?: string | null;
  at: string;
}

/** "Efectivo · recibido $100.000, cambio $23.500" (o solo el metodo si no se anoto lo recibido).
 *  Cuenta dividida: "Dividido en 3: Efectivo $12.000 + Transferencia $9.500 + …". */
export function paymentDetail(order: {
  paymentMethod?: PaymentMethod | null;
  cashReceivedCents?: number | null;
  changeCents?: number | null;
  payments?: OrderPayment[] | null;
}) {
  if (order.payments?.length) {
    const fmt = (n: number) => n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
    return `Dividido en ${order.payments.length}: ${order.payments.map((p) => `${PAYMENT_LABELS[p.method]} ${fmt(p.amountCents)}`).join(" + ")}`;
  }
  const method = order.paymentMethod ? PAYMENT_LABELS[order.paymentMethod] : "sin método";
  if (order.cashReceivedCents == null) return method;
  const fmt = (n: number) => n.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
  return `${method} · recibido ${fmt(order.cashReceivedCents)}, cambio ${fmt(order.changeCents ?? 0)}`;
}

/** "Invitación de la casa" u "Otro: cumpleaños", para el ticket, la cola y el historial. */
export function discountLabel(d: { reason: DiscountReason; note?: string | null; percent?: number | null }) {
  const reason = d.reason === "OTRO" && d.note ? d.note : DISCOUNT_REASON_LABELS[d.reason];
  return d.percent ? `${reason} (${d.percent} %)` : reason;
}

/** Cliente identificado por el personal (lookupCustomer): solo nombre y codigo, sin contacto. */
/**
 * Pedido que se esta modificando en "Tomar pedido" (null: se toma uno nuevo). Lo fija el boton de
 * modificar de la cola; el ticket lo carga al abrirse y lo suelta al guardar, cancelar o salir.
 */
export function useEditingOrder() {
  return useState<any | null>("lq-editing-order", () => null);
}

/** Se puede modificar: sin cobrar y con mesa o para llevar (los web para recoger, no). */
export function canEditOrder(order: any) {
  return !!order.serviceType && !order.paidAt && order.status !== "CANCELADO" && !order.payments?.length;
}

export interface CustomerMatch {
  id: string;
  name: string;
  customerCode: string;
  avatar?: string | null;
  // Tiene sellos para canjear la recompensa (motivo "Canje de sellos").
  rewardAvailable?: boolean;
}

// Campos compartidos por la cola en vivo y el historial (y lo que devuelve "Tomar pedido", para
// imprimir su ticket): mismo tipo `Order` en todos los casos.
export const ORDER_FIELDS = `
  id
  code
  statusHistory {
    staffName
    staffAvatar
  }
  source
  serviceType
  table
  note
  status
  totalCents
  packagingCents
  redemption {
    lineIndex
    name
    amountCents
    staffName
  }
  discount {
    percent
    amountCents
    reason
    note
    staffName
  }
  takeaway
  pickupSlot
  createdAt
  updatedAt
  paidAt
  paymentMethod
  paidByName
  paidByAvatar
  cashReceivedCents
  changeCents
  payments {
    amountCents
    method
    cashReceivedCents
    changeCents
    units {
      lineIndex
      quantity
    }
    staffName
    at
  }
  paidCents
  remainingCents
  paidUnits
  split {
    mode
    parts
  }
  awaitingPayment
  editedAt
  editedByName
  customer {
    id
    name
    customerCode
    avatar
    rewardAvailable
    stampsBalance
  }
  items {
    menuItemId
    name
    priceCents
    regularPriceCents
    offerName
    quantity
    isCombo
    options {
      groupId
      optionId
      groupName
      name
      isDefault
      priceDeltaCents
    }
  }
`;

const QUEUE_QUERY = gql`query OrderQueue { orderQueue { ${ORDER_FIELDS} } }`;
const QUEUE_SUBSCRIPTION = gql`subscription OrderQueueUpdated { orderQueueUpdated { ${ORDER_FIELDS} } }`;
const HISTORY_QUERY = gql`
  query OrderHistory($limit: Int, $from: String, $to: String, $staffId: ID, $customerId: ID, $place: String, $paymentMethod: String, $menuItemId: ID) {
    orderHistory(limit: $limit, from: $from, to: $to, staffId: $staffId, customerId: $customerId, place: $place, paymentMethod: $paymentMethod, menuItemId: $menuItemId) { ${ORDER_FIELDS} }
  }
`;

/** Filtros del historial (ver HistoryFilters.vue): instantes ISO y ids, null = sin filtrar. */
export interface HistoryFilter {
  from: string | null;
  to: string | null;
  staffId: string | null;
  customerId: string | null;
  /** Numero de mesa, "Barra", "LLEVAR" o "WEB" (web para recoger). */
  place: string | null;
  /** EFECTIVO, TARJETA, TRANSFERENCIA o SIN_METODO. */
  paymentMethod: string | null;
  /** Que lleve este producto. */
  menuItemId: string | null;
}

const DELETE_ORDER = gql`
  mutation DeleteOrder($id: ID!) {
    deleteOrder(id: $id)
  }
`;

const SET_STATUS = gql`
  mutation SetOrderStatus($id: ID!, $status: OrderStatus!, $paymentMethod: PaymentMethod, $cashReceivedCents: Int) {
    setOrderStatus(id: $id, status: $status, paymentMethod: $paymentMethod, cashReceivedCents: $cashReceivedCents) {
      id
      status
      awaitingPayment
      paidAt
      paymentMethod
      cashReceivedCents
      changeCents
    }
  }
`;

const MARK_PAID = gql`
  mutation MarkOrderPaid($id: ID!, $method: PaymentMethod!, $cashReceivedCents: Int) {
    markOrderPaid(id: $id, method: $method, cashReceivedCents: $cashReceivedCents) {
      id
      status
      paidAt
      paymentMethod
      cashReceivedCents
      changeCents
      awaitingPayment
    }
  }
`;

const ADD_PAYMENT = gql`
  mutation AddOrderPayment($id: ID!, $method: PaymentMethod!, $cashReceivedCents: Int, $units: [OrderPaymentUnitsInput!], $parts: Int, $amountCents: Int) {
    addOrderPayment(id: $id, method: $method, cashReceivedCents: $cashReceivedCents, units: $units, parts: $parts, amountCents: $amountCents) { ${ORDER_FIELDS} }
  }
`;
const UNDO_PAYMENT = gql`
  mutation UndoOrderPayment($id: ID!) {
    undoOrderPayment(id: $id) { ${ORDER_FIELDS} }
  }
`;

const SET_DISCOUNTS = gql`
  mutation SetOrderDiscounts($id: ID!, $redemption: OrderRedemptionInput, $discount: OrderDiscountInput) {
    setOrderDiscounts(id: $id, redemption: $redemption, discount: $discount) {
      id
      totalCents
      redemption {
        lineIndex
        name
        amountCents
        staffName
      }
      discount {
        percent
        amountCents
        reason
        note
        staffName
      }
    }
  }
`;

const ASSIGN_CUSTOMER = gql`
  mutation AssignOrderCustomer($orderId: ID!, $customerId: ID!) {
    assignOrderCustomer(orderId: $orderId, customerId: $customerId) {
      id
      customer {
        name
        customerCode
        avatar
      }
    }
  }
`;

// La cola tiene tres pasos: nuevo -> servido -> cobrado (y entonces sale de la cola).
// "Servido" es ENTREGADO: de mesa o barra queda en la columna de servidos hasta cobrarlo; los
// demas se cobran al servirlos y salen directamente.
// "En preparación" (EN_PREPARACION) y "listo" (LISTO) estan desactivados y no se muestran, pero
// no se eliminan: un pedido antiguo en esos estados aparece con los nuevos y se sirve igual.
// Para volver a activarlos: ponerlos en QUEUE_COLUMNS, NEXT_STATUS y PREV_STATUS.
// COBRADO no es un estado ni parte de la cola: los ultimos pedidos ya servidos y cobrados (cerrados),
// para tenerlos a mano un rato (reimprimir el ticket, comprobar que se cobro).
const QUEUE_COLUMNS = ["NUEVO", "POR_COBRAR", "COBRADO"] as const;
const RECENT_LIMIT = 6;
const ACTIVE_STATUSES = ["NUEVO", "EN_PREPARACION", "LISTO"];
const STATUS_LABELS: Record<string, string> = {
  NUEVO: "Nuevos",
  EN_PREPARACION: "En preparación",
  LISTO: "Listos",
  POR_COBRAR: "Servidos",
  COBRADO: "Últimos cobrados",
  ENTREGADO: "Servido",
  CANCELADO: "Cancelado",
};
const NEXT_STATUS: Record<string, string> = {
  NUEVO: "ENTREGADO",
  EN_PREPARACION: "ENTREGADO",
  LISTO: "ENTREGADO",
};
// Un paso atras, solo antes de servir (la API rechaza volver desde ENTREGADO).
const PREV_STATUS: Record<string, string> = {
  EN_PREPARACION: "NUEVO",
};
const PREV_LABEL: Record<string, string> = {
  EN_PREPARACION: "Volver a nuevos",
};

/**
 * Centraliza la cola de pedidos en vivo y el historial bajo demanda del panel de personal,
 * para que `staff/index.vue` no acumule cada vez mas "wiring" de queries a medida que crece
 * con nuevas pestañas.
 */
export function useStaffOrders(enabled: Ref<boolean> | ComputedRef<boolean>) {
  // --- Cola en vivo (query inicial + subscription) ---
  const orders = ref<any[]>([]);
  const {
    permission: notificationPermission,
    requestPermission: requestNotificationPermission,
    muted: notificationsMuted,
    toggleMuted: toggleNotificationsMuted,
    showNewOrderNotification,
  } = useOrderNotifications();

  // Apollo devuelve (y congela con Object.freeze) los arrays/objetos que salen de su cache:
  // por eso aqui nunca se mutan `orders.value` ni sus elementos en sitio (.push/.splice/[i]=),
  // siempre se reemplaza por un array u objeto nuevo. Mutar un array congelado no avisa con
  // un error visible: la excepcion queda atrapada dentro del observable de Apollo y la unica
  // señal es que la cola deja de actualizarse en vivo sin explicacion.
  //
  // La cola se carga con una consulta suelta (client.query), NO con useQuery: useQuery se queda
  // vigilando la cache y, cada vez que un pedido de su lista inicial cambia (por la suscripcion o
  // por una mutacion), vuelve a emitir esa lista inicial. Reemplazar la cola con ella borraba los
  // pedidos llegados despues por la suscripcion, que no estan en esa lista: "desaparecian" al
  // cambiar de estado otro pedido y solo volvian al recargar la pagina.
  let queueRequest = 0;
  async function refetchQueue() {
    if (!enabled.value) return;
    const request = ++queueRequest;
    const { data } = await useNuxtApp().$apollo.defaultClient.query({ query: QUEUE_QUERY, fetchPolicy: "network-only" });
    // Si se pidio otra recarga mientras tanto, gana la ultima.
    if (request === queueRequest && data?.orderQueue) orders.value = [...data.orderQueue];
  }
  if (import.meta.client) {
    watch(enabled, (on) => on && refetchQueue().catch(() => {}), { immediate: true });
  }

  const { onResult: onQueueUpdate, onError: onQueueError } = useSubscription(QUEUE_SUBSCRIPTION, null, () => ({
    enabled: enabled.value,
  }));
  onQueueError((err: any) => {
    logSubscriptionError("[useStaffOrders] error en la suscripcion de la cola", err);
  });
  onQueueUpdate((r: any) => {
    const updated = r.data?.orderQueueUpdated;
    if (!updated) return;
    const idx = orders.value.findIndex((o) => o.id === updated.id);

    // Sale de la cola al cancelarse o al cerrarse (entregado y, si es de mesa, cobrado); lo cerrado
    // pasa a la columna de ultimos cobrados.
    if (updated.status === "CANCELADO" || (updated.status === "ENTREGADO" && !updated.awaitingPayment)) {
      if (idx >= 0) orders.value = orders.value.filter((o) => o.id !== updated.id);
      if (updated.status === "ENTREGADO") recentClosed.value = mergeRecent([updated], recentClosed.value);
      return;
    }
    if (idx >= 0) {
      // Cambio de estado de un pedido ya visible: se conserva el flag `_isNew` que pudiera
      // tener (por si el pulso de "nuevo" seguia activo) en vez de perderlo al reemplazar.
      const next = orders.value.slice();
      next[idx] = { ...updated, _isNew: orders.value[idx]._isNew };
      orders.value = next;
      return;
    }
    // No estaba en la cola y no es nuevo (p. ej. se perdio un evento): se añade sin avisar.
    if (updated.status !== "NUEVO") {
      orders.value = [...orders.value, updated];
      return;
    }
    // Alta real (el id no estaba en la cola): aviso sonoro + notificacion + pulso visual temporal.
    orders.value = [...orders.value, { ...updated, _isNew: true }];
    playNewOrderChime();
    showNewOrderNotification(updated);
    setTimeout(() => {
      const i = orders.value.findIndex((o) => o.id === updated.id);
      if (i < 0) return;
      const next = orders.value.slice();
      next[i] = { ...next[i], _isNew: false };
      orders.value = next;
    }, 3000);
  });

  // --- Ultimos cobrados: los mas recientes del historial y, despues, los que se cierran en vivo ---
  const recentClosed = ref<any[]>([]);
  const { onResult: onRecentResult, refetch: refetchRecent } = useQuery(HISTORY_QUERY, { limit: 20 }, () => ({
    enabled: enabled.value,
    fetchPolicy: "network-only",
  }));
  onRecentResult((r: any) => {
    if (r.data?.orderHistory) recentClosed.value = mergeRecent(r.data.orderHistory, recentClosed.value);
  });
  // Lo que pasa mientras el websocket esta caido no llega por la suscripcion: al (re)conectar se
  // recarga la cola. Pasa al elegir quien toma un pedido en la cuenta compartida (el token nuevo
  // reinicia el websocket y el pedido se crea antes de que la suscripcion vuelva) y con cortes de wifi.
  if (import.meta.client) {
    const ws = (useNuxtApp() as any)._apolloWsClients?.default;
    const off = ws?.on?.("connected", () => {
      if (!enabled.value) return;
      refetchQueue()?.catch(() => {});
      refetchRecent()?.catch(() => {});
    });
    if (off) onScopeDispose(off);
  }

  /** Nuevos primero; sin repetir (gana la version mas reciente) y sin cancelados. */
  function mergeRecent(incoming: any[], current: any[]) {
    const seen = new Set<string>();
    return [...incoming, ...current]
      .filter((o) => o.status === "ENTREGADO" && !o.awaitingPayment && !seen.has(o.id) && seen.add(o.id))
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .slice(0, RECENT_LIMIT);
  }

  const groupedQueue = computed(() =>
    QUEUE_COLUMNS.map((status) => ({
      status,
      orders:
        status === "COBRADO"
          ? recentClosed.value
          : orders.value.filter((o) =>
              status === "POR_COBRAR" ? o.status === "ENTREGADO" && o.awaitingPayment : ACTIVE_STATUSES.includes(o.status)
            ),
    }))
  );

  // --- Historial (bajo demanda, sin subscription) ---
  const historyOrders = ref<any[]>([]);
  const historyLoading = ref(false);
  const historyLoaded = ref(false);
  let historyFilter: HistoryFilter | null = null;
  let historyRequest = 0;

  /** Sin argumento, solo la primera vez (al abrir la pestaña); con filtro, vuelve a cargar. */
  async function loadHistory(filter?: HistoryFilter) {
    if (filter) historyFilter = Object.values(filter).some(Boolean) ? filter : null;
    // Al volver a la pestaña los filtros empiezan vacios: si la lista estaba filtrada, se recarga entera.
    else if (historyFilter) historyFilter = null;
    else if (historyLoaded.value || historyLoading.value) return;
    // Si se cambia un filtro con otra carga en curso, gana la ultima.
    const request = ++historyRequest;
    historyLoading.value = true;
    try {
      const { defaultClient } = useNuxtApp().$apollo;
      const { data } = await defaultClient.query({
        query: HISTORY_QUERY,
        // Con filtros se busca algo concreto: se traen mas.
        variables: { limit: historyFilter ? 200 : 50, ...historyFilter },
        fetchPolicy: "network-only",
      });
      if (request !== historyRequest) return;
      historyOrders.value = data?.orderHistory ? [...data.orderHistory] : [];
      historyLoaded.value = true;
    } finally {
      if (request === historyRequest) historyLoading.value = false;
    }
  }

  // --- Cambios de estado (avanzar / cancelar) ---
  const { mutate: setStatus } = useMutation(SET_STATUS);

  function nextStatus(status: string) {
    return NEXT_STATUS[status];
  }
  // Pedido con un cambio de estado en curso: sus botones se desactivan para evitar el doble clic.
  const busyOrderId = ref("");
  const actionError = ref("");

  /**
   * La API rechaza las transiciones no validas (p. ej. si otra persona ya movio el pedido):
   * se muestra el motivo y se recarga la cola para ver el estado real. Devuelve si se aplico.
   */
  // cashReceivedCents: solo al entregar y cobrar en efectivo, lo que entrego el cliente (si se anoto).
  async function changeStatus(order: any, status: string, paymentMethod?: PaymentMethod, cashReceivedCents?: number | null) {
    if (busyOrderId.value) return false;
    busyOrderId.value = order.id;
    actionError.value = "";
    try {
      await setStatus({ id: order.id, status, paymentMethod: paymentMethod ?? null, cashReceivedCents: cashReceivedCents ?? null });
      return true;
    } catch (err: any) {
      actionError.value = err?.message ?? "No se pudo cambiar el estado del pedido";
      await refetchQueue()?.catch(() => {});
      return false;
    } finally {
      busyOrderId.value = "";
    }
  }
  async function advance(order: any) {
    const status = nextStatus(order.status);
    if (!status) return false;
    return changeStatus(order, status);
  }
  /** Para llevar o web: se cobra al servirlo, asi que antes se elige el metodo de pago. */
  function paysOnDelivery(order: any) {
    return ACTIVE_STATUSES.includes(order.status) && order.serviceType !== "MESA";
  }
  async function deliverAndPay(order: any, method: PaymentMethod, cashReceivedCents: number | null = null) {
    return changeStatus(order, "ENTREGADO", method, cashReceivedCents);
  }
  async function goBack(order: any) {
    const status = PREV_STATUS[order.status];
    if (!status) return false;
    return changeStatus(order, status);
  }
  function prevStatusLabel(order: any) {
    return PREV_LABEL[order.status];
  }
  async function cancelOrder(order: any) {
    return changeStatus(order, "CANCELADO");
  }

  // Eliminar un pedido del historial (solo gestion): la API deshace stock, sellos, opinion y fotos.
  const { mutate: deleteOrderMutation } = useMutation(DELETE_ORDER);
  const deleteError = ref("");
  async function deleteOrder(order: any) {
    if (busyOrderId.value) return false;
    busyOrderId.value = order.id;
    deleteError.value = "";
    try {
      await deleteOrderMutation({ id: order.id });
      // Fuera tambien de la cache: si no, la consulta de "ultimos cobrados" (que sigue vigilando
      // la cache) podria volver a traerlo cuando cambie otro pedido de su lista.
      const cache = useNuxtApp().$apollo.defaultClient.cache;
      cache.evict({ id: cache.identify({ __typename: "Order", id: order.id }) });
      cache.gc();
      historyOrders.value = historyOrders.value.filter((o) => o.id !== order.id);
      recentClosed.value = recentClosed.value.filter((o) => o.id !== order.id);
      return true;
    } catch (err: any) {
      deleteError.value = err?.message ?? "No se pudo eliminar el pedido";
      return false;
    } finally {
      busyOrderId.value = "";
    }
  }

  // Asociar cliente a un pedido tomado sin el (para que los sellos vayan a su cuenta). La cola
  // se actualiza sola con la suscripcion; si falla, mismo aviso que un cambio de estado rechazado.
  const { mutate: assignCustomerMutation } = useMutation(ASSIGN_CUSTOMER);
  async function assignCustomer(order: any, customer: CustomerMatch) {
    if (busyOrderId.value) return false;
    busyOrderId.value = order.id;
    actionError.value = "";
    try {
      await assignCustomerMutation({ orderId: order.id, customerId: customer.id });
      return true;
    } catch (err: any) {
      actionError.value = err?.message ?? "No se pudo asignar el cliente";
      await refetchQueue()?.catch(() => {});
      return false;
    } finally {
      busyOrderId.value = "";
    }
  }

  // Canje y descuento de un pedido aun sin cobrar (null: sin el). Devuelve el error para mostrarlo
  // en el propio modal, que sigue abierto; la cola se actualiza con la suscripcion.
  const { mutate: setDiscountsMutation } = useMutation(SET_DISCOUNTS);
  async function setDiscounts(order: any, value: OrderDiscounts): Promise<string | null> {
    if (busyOrderId.value) return "Espera a que termine la acción en curso";
    busyOrderId.value = order.id;
    try {
      await setDiscountsMutation({ id: order.id, redemption: value.redemption, discount: value.discount });
      return null;
    } catch (err: any) {
      await refetchQueue()?.catch(() => {});
      return err?.message ?? "No se pudo aplicar el descuento";
    } finally {
      busyOrderId.value = "";
    }
  }

  // Cobro de pedidos de mesa o barra (antes o despues de entregar).
  const { mutate: markPaidMutation } = useMutation(MARK_PAID);
  async function markPaid(order: any, method: PaymentMethod, cashReceivedCents: number | null = null) {
    if (busyOrderId.value) return false;
    busyOrderId.value = order.id;
    actionError.value = "";
    try {
      await markPaidMutation({ id: order.id, method, cashReceivedCents });
      return true;
    } catch (err: any) {
      actionError.value = err?.message ?? "No se pudo cobrar el pedido";
      await refetchQueue()?.catch(() => {});
      return false;
    } finally {
      busyOrderId.value = "";
    }
  }

  // Cuenta dividida: cobra la parte de una persona (por productos, a partes iguales o cantidad libre) o deshace la
  // ultima. Devuelven el pedido actualizado (para el ticket de la parte) o el error para el modal.
  const { mutate: addPaymentMutation } = useMutation(ADD_PAYMENT);
  const { mutate: undoPaymentMutation } = useMutation(UNDO_PAYMENT);
  async function runPaymentAction(order: any, action: () => Promise<any>, fallback: string): Promise<{ order: any | null; error: string | null }> {
    if (busyOrderId.value) return { order: null, error: "Espera a que termine la acción en curso" };
    busyOrderId.value = order.id;
    try {
      return { order: await action(), error: null };
    } catch (err: any) {
      await refetchQueue()?.catch(() => {});
      return { order: null, error: err?.message ?? fallback };
    } finally {
      busyOrderId.value = "";
    }
  }
  function addPayment(
    order: any,
    part: { method: PaymentMethod; cashReceivedCents?: number | null; units?: { lineIndex: number; quantity: number }[] | null; parts?: number | null; amountCents?: number | null }
  ) {
    return runPaymentAction(
      order,
      async () =>
        (await addPaymentMutation({ id: order.id, method: part.method, cashReceivedCents: part.cashReceivedCents ?? null, units: part.units ?? null, parts: part.parts ?? null, amountCents: part.amountCents ?? null }))?.data?.addOrderPayment ?? null,
      "No se pudo cobrar esta parte"
    );
  }
  function undoPayment(order: any) {
    return runPaymentAction(order, async () => (await undoPaymentMutation({ id: order.id }))?.data?.undoOrderPayment ?? null, "No se pudo deshacer la parte");
  }

  /** Donde va el pedido: mesa (la pida el personal o el cliente desde el local), para llevar o recogida. */
  function serviceLabel(order: any) {
    if (order.serviceType === "MESA") {
      return order.source === "WEB" ? `${tableLabel(order.table)} · pedido por el cliente` : tableLabel(order.table);
    }
    if (order.serviceType === "LLEVAR") return "Para llevar";
    return `Recogida: ${formatTime(order.pickupSlot)}`;
  }

  function statusLabel(status: string) {
    return STATUS_LABELS[status] ?? status;
  }
  const { formatTime, formatDateTime } = useStoreTime();

  return {
    orders,
    groupedQueue,
    historyOrders,
    historyLoading,
    loadHistory,
    advance,
    goBack,
    paysOnDelivery,
    deliverAndPay,
    prevStatusLabel,
    cancelOrder,
    deleteOrder,
    deleteError,
    assignCustomer,
    markPaid,
    addPayment,
    undoPayment,
    setDiscounts,
    busyOrderId,
    actionError,
    nextStatus,
    statusLabel,
    serviceLabel,
    formatTime,
    formatDateTime,
    notificationPermission,
    requestNotificationPermission,
    notificationsMuted,
    toggleNotificationsMuted,
  };
}
