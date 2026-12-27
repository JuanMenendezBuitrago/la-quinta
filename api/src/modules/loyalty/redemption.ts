import { randomUUID } from "crypto";
import { Types } from "mongoose";
import { redisClient } from "../../config/redis";
import { LoyaltyTransaction, LOYALTY_RULES } from "./model";
import { maxPhotoStampsPerCard, rewardThresholdStamps } from "../settings/resolvers";
import { photoStampsInCard } from "./card";

/**
 * Canje de la recompensa como descuento de un pedido ("Canje de sellos"). El descuento vive en
 * "orders", pero los sellos tienen que estar disponibles en el momento de aplicarlo: por eso
 * "orders" llama aqui directamente en vez de por el bus de eventos (que no devuelve respuesta).
 *
 * El ledger no se edita: canjear es una fila "canje" de -10 con el pedido, y devolverlo (quitar el
 * descuento o cancelar el pedido) otra "canje" de +10 con el mismo pedido. Lo que el pedido tiene
 * retenido es la suma de sus filas de canje, asi que ambas operaciones son idempotentes.
 */

export async function stampsBalance(customerId: string) {
  const [row] = await LoyaltyTransaction.aggregate<{ total: number }>([
    { $match: { customerId: new Types.ObjectId(customerId) } },
    { $group: { _id: null, total: { $sum: "$stamps" } } },
  ]);
  return row?.total ?? 0;
}

/**
 * Sellos que caben aun en la tarjeta: con la tarjeta llena no se suman mas hasta que se canjea.
 * Lo miran los pedidos, las fotos y los ajustes del personal.
 */
export async function roomOnCard(customerId: string) {
  const [balance, threshold] = await Promise.all([stampsBalance(customerId), rewardThresholdStamps()]);
  return Math.max(0, threshold - balance);
}

/** Sellos que el pedido tiene canjeados ahora mismo (0 o la recompensa). */
export async function orderRedeemedStamps(orderId: string) {
  const [row] = await LoyaltyTransaction.aggregate<{ total: number }>([
    { $match: { orderId: new Types.ObjectId(orderId), reason: "canje" } },
    { $group: { _id: null, total: { $sum: "$stamps" } } },
  ]);
  return -(row?.total ?? 0);
}

export async function assertRewardAvailable(customerId: string) {
  const [balance, threshold] = await Promise.all([stampsBalance(customerId), rewardThresholdStamps()]);
  if (balance < threshold) {
    throw new Error(`El cliente tiene ${balance} de ${threshold} sellos: todavia no puede canjear`);
  }
}

/**
 * Candado por cliente en Redis, para todo lo que mira el saldo y luego apunta un movimiento: dos
 * canjes a la vez (doble toque, dos tablets) pasarian los dos la comprobacion y se canjearia dos
 * veces, y dos pedidos cobrados a la vez pasarian la tarjeta del tope. Con el candado van en fila: el
 * segundo ya ve el saldo nuevo. Caduca solo (PX) por si la API se cae a medias. No se puede anidar.
 */
export async function withCardLock<T>(customerId: string, fn: () => Promise<T>): Promise<T> {
  const key = `lock:tarjeta:${customerId}`;
  const token = randomUUID();
  const deadline = Date.now() + 5000;
  while ((await redisClient.set(key, token, "PX", 10000, "NX")) !== "OK") {
    if (Date.now() > deadline) throw new Error("Hay otro movimiento de sellos de este cliente en curso: vuelve a intentarlo");
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  try {
    return await fn();
  } finally {
    // Solo se suelta si sigue siendo nuestro (si caduco, puede ser ya de otro).
    await redisClient.eval(RELEASE_LOCK, 1, key, token);
  }
}
const RELEASE_LOCK = `if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end`;

/**
 * Resta la recompensa a cuenta de ese pedido, si no la tiene ya. El saldo se mira aqui, dentro del
 * candado (assertRewardAvailable antes sirve para fallar pronto, sin crear nada).
 */
export async function redeemForOrder(customerId: string, orderId: string, staffId: string) {
  await withCardLock(customerId, async () => {
    if ((await orderRedeemedStamps(orderId)) > 0) return;
    await assertRewardAvailable(customerId);
    await LoyaltyTransaction.create({
      customerId,
      stamps: -(await rewardThresholdStamps()),
      reason: "canje",
      orderId,
      staffId,
      note: "Canje en el pedido",
    });
  });
}

/** Si una foto aprobada le sumaria hoy un sello: la tarjeta no esta llena ni en su tope de sellos por foto. */
export async function photoStampFits(customerId: string) {
  if ((await roomOnCard(customerId)) < LOYALTY_RULES.stampsPerApprovedPhoto) return false; // tarjeta llena
  const max = await maxPhotoStampsPerCard();
  return max === null || (await photoStampsInCard(customerId, await rewardThresholdStamps())) < max;
}

/**
 * Sello por una foto de cliente aprobada. Quien la aprueba (modules/photos) decide si toca:
 * uno por producto y pedido, que lleva la cuenta en la propia foto (stampAwarded). Aqui se mira el
 * tope de sellos por foto de cada tarjeta (Configuracion) y que la tarjeta no este llena: false si
 * no se suma.
 */
export async function awardPhotoStamp(customerId: string, orderId: string, menuItem: { id: string; name: string }, staffId: string) {
  return withCardLock(customerId, async () => {
    if (!(await photoStampFits(customerId))) return false;
    await LoyaltyTransaction.create({
      customerId,
      stamps: LOYALTY_RULES.stampsPerApprovedPhoto,
      reason: "foto",
      orderId,
      staffId,
      note: `Foto publicada: ${menuItem.name}`.slice(0, 200),
      items: [{ menuItemId: new Types.ObjectId(menuItem.id), name: menuItem.name, stamps: LOYALTY_RULES.stampsPerApprovedPhoto }],
    });
    return true;
  });
}

/** Devuelve los sellos canjeados en ese pedido, si los hay (se quito el descuento o se cancelo). */
export async function refundOrderRedemption(
  customerId: string,
  orderId: string,
  note: string,
  staffId?: string
) {
  const held = await orderRedeemedStamps(orderId);
  if (held <= 0) return;
  await LoyaltyTransaction.create({
    customerId,
    stamps: held,
    reason: "canje",
    orderId,
    ...(staffId ? { staffId } : {}),
    note,
  });
}
