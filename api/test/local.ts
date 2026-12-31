/** Un local de prueba: carta, personal y clientes, y las acciones de la API tal como las pide la web. */
import { TEST_DB } from "./entorno";
import { after, before } from "node:test";
import { graphql } from "graphql";
import mongoose, { Types } from "mongoose";
import { connectMongo } from "../src/config/db";
import { internalEvents } from "../src/config/events";
import { pubsub } from "../src/config/pubsub";
import { redisClient, redisPub, redisSub } from "../src/config/redis";
import type { GraphQLContext } from "../src/graphql/context";
import { schema } from "../src/graphql/schema";
import { registerLoyaltyListeners } from "../src/modules/loyalty/listeners";
import { LoyaltyTransaction } from "../src/modules/loyalty/model";
import { stampsBalance } from "../src/modules/loyalty/redemption";
import { MenuCategory, MenuItem, ModifierGroup } from "../src/modules/menu/model";
import { Order } from "../src/modules/orders/model";
import { SiteSettings } from "../src/modules/settings/model";
import { User } from "../src/modules/users/model";

// Los sellos se suman en segundo plano al cerrar el pedido. Se guarda lo que hace cada aviso para
// poder esperarlo (sellosAlDia) en vez de dormir un rato y cruzar los dedos.
const running = new Set<Promise<unknown>>();
function registerTracked() {
  const on = internalEvents.on.bind(internalEvents);
  internalEvents.on = ((name: string, fn: (payload: unknown) => unknown) =>
    on(name, (payload) => {
      const job = Promise.resolve(fn(payload)).finally(() => running.delete(job));
      running.add(job);
    })) as typeof internalEvents.on;
  registerLoyaltyListeners();
  internalEvents.on = on as typeof internalEvents.on;
}
async function sellosAlDia() {
  while (running.size) await Promise.all(running);
}

export const CAFE = 5000;
export const TORTA = 8000;
export const AGUA = 3000;
export const LECHE_AVENA = 1500;
export const EMPAQUE = 1000;

/** Datos fijos de la carta; los rellena usarLocal() antes de las pruebas. */
export const carta = { cafe: "", torta: "", agua: "", agotado: "", avena: "", bebidas: "" };

export const BARRA = { staff: "barra" } as const;
export const GESTION = { staff: "gestion" } as const;
export type Quien = { staff: "barra" | "gestion" } | { cliente: string };
export const staffIds = { barra: new Types.ObjectId().toString(), gestion: new Types.ObjectId().toString() };

/** Conecta, crea la carta antes de las pruebas del archivo y lo borra todo al final. */
export function usarLocal() {
  before(async () => {
    await connectMongo();
    // Sin los indices, dos peticiones a la vez podrian comportarse distinto que en produccion.
    await Promise.all([Order.init(), User.init(), LoyaltyTransaction.init()]);
    const [bebidas, dulces] = await MenuCategory.create([{ name: "Bebidas", order: 1 }, { name: "Dulces", order: 2 }]);
    const leche = await ModifierGroup.create({
      name: "Leche",
      options: [{ name: "Entera", priceDeltaCents: 0 }, { name: "Avena", priceDeltaCents: LECHE_AVENA }],
    });
    const [cafe, torta, agua, agotado] = await MenuItem.create([
      { name: "Café", categoryId: bebidas._id, priceCents: CAFE, modifiers: [{ groupId: leche._id, defaultOptionId: leche.options[0]._id }] },
      { name: "Torta", categoryId: dulces._id, priceCents: TORTA },
      { name: "Agua", categoryId: bebidas._id, priceCents: AGUA },
      { name: "Agotado", categoryId: dulces._id, priceCents: 1000, available: false },
    ]);
    Object.assign(carta, {
      cafe: cafe.id, torta: torta.id, agua: agua.id, agotado: agotado.id, avena: leche.options[1]._id.toString(), bebidas: bebidas.id,
    });
    await configurar({});
    registerTracked();
  });
  after(async () => {
    await sellosAlDia();
    // Solo la base que ha creado este archivo.
    if (mongoose.connection.name !== TEST_DB) throw new Error("La base conectada no es la de la prueba");
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    for (const r of [redisClient, redisPub, redisSub]) r.disconnect();
  });
}

/** Configuracion del local: lo que no se indique vuelve a los valores de las pruebas. */
export async function configurar(cambios: Record<string, unknown>) {
  await SiteSettings.deleteMany({});
  await SiteSettings.create({ packagingFeeCents: EMPAQUE, rewardThresholdStamps: 10, stampsMode: "PRODUCTO", stampsPerItem: 1, ...cambios });
}

let n = 0;
/** Cliente nuevo, con los sellos que se digan. */
export async function cliente(sellos = 0) {
  n++;
  const user = await User.create({ name: `Cliente ${n}`, email: `cliente${n}@example.test`, customerCode: `LQ-T${n}` });
  if (sellos) await LoyaltyTransaction.create({ customerId: user._id, stamps: sellos, reason: "ajuste", note: "prueba" });
  return user.id as string;
}

export async function saldo(customerId: string) {
  await sellosAlDia();
  return stampsBalance(customerId);
}

/** Lanza una operacion como esa persona. Falla con el mismo mensaje que veria en pantalla. */
export async function api<T = any>(quien: Quien, source: string, variableValues: Record<string, unknown> = {}): Promise<T> {
  const contextValue: GraphQLContext = {
    pubsub,
    clientIp: null,
    customerId: "cliente" in quien ? quien.cliente : null,
    staff: "staff" in quien ? { id: staffIds[quien.staff], accountId: staffIds[quien.staff], role: quien.staff, socialMedia: false } : null,
  };
  const { data, errors } = await graphql({ schema, source, variableValues, contextValue });
  if (errors?.length) throw new Error(errors[0].message);
  return Object.values(data!)[0] as T;
}

/** Como sale el pedido de la base, no lo que responde la mutacion. */
export async function pedido(id: string) {
  await sellosAlDia();
  const order = await Order.findById(id).lean();
  if (!order) throw new Error("El pedido no existe");
  return order;
}

export const linea = (menuItemId: string, quantity = 1, optionIds?: string[]) => ({ menuItemId, quantity, optionIds });

/** Pedido tomado por el personal; por defecto, de mesa y sin cobrar. Devuelve su id. */
export async function tomar(input: Record<string, unknown>, quien: Quien = BARRA) {
  const base = input.serviceType === "LLEVAR" ? {} : { serviceType: "MESA", table: "3" };
  const order = await api(quien, `mutation($input: StaffOrderInput!) { createStaffOrder(input: $input) { id } }`, { input: { ...base, ...input } });
  return order.id as string;
}
export const estado = (id: string, status: string, paymentMethod?: string, cashReceivedCents?: number) =>
  api(BARRA, `mutation($id: ID!, $status: OrderStatus!, $paymentMethod: PaymentMethod, $cashReceivedCents: Int) {
    setOrderStatus(id: $id, status: $status, paymentMethod: $paymentMethod, cashReceivedCents: $cashReceivedCents) { id } }`, { id, status, paymentMethod, cashReceivedCents });
export const cobrar = (id: string, method = "EFECTIVO", cashReceivedCents?: number) =>
  api(BARRA, `mutation($id: ID!, $method: PaymentMethod!, $cashReceivedCents: Int) { markOrderPaid(id: $id, method: $method, cashReceivedCents: $cashReceivedCents) { id } }`, { id, method, cashReceivedCents });
export const cobrarParte = (id: string, parte: Record<string, unknown>, method = "EFECTIVO") =>
  api(BARRA, `mutation($id: ID!, $method: PaymentMethod!, $cashReceivedCents: Int, $units: [OrderPaymentUnitsInput!], $parts: Int, $amountCents: Int) {
    addOrderPayment(id: $id, method: $method, cashReceivedCents: $cashReceivedCents, units: $units, parts: $parts, amountCents: $amountCents) { id } }`, { id, method, ...parte });
export const deshacerParte = (id: string) => api(BARRA, `mutation($id: ID!) { undoOrderPayment(id: $id) { id } }`, { id });
export const rebajar = (id: string, rebaja: { redemption?: unknown; discount?: unknown }, quien: Quien = BARRA) =>
  api(quien, `mutation($id: ID!, $redemption: OrderRedemptionInput, $discount: OrderDiscountInput) {
    setOrderDiscounts(id: $id, redemption: $redemption, discount: $discount) { id } }`, { id, ...rebaja });
export const modificar = (id: string, input: Record<string, unknown>) =>
  api(BARRA, `mutation($id: ID!, $input: StaffOrderUpdateInput!) { updateStaffOrder(id: $id, input: $input) { id } }`, { id, input: { serviceType: "MESA", table: "3", ...input } });
/** Codigo de canje que el cliente genera en su cuenta. */
export const codigoDeCanje = async (customerId: string) =>
  (await api(({ cliente: customerId }), `mutation { requestRedeemCode { code } }`)).code as string;

/** De varias peticiones a la vez, cuantas salieron bien. */
export async function aLaVez(peticiones: Promise<unknown>[]) {
  return (await Promise.allSettled(peticiones)).filter((r) => r.status === "fulfilled").length;
}
