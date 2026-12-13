import { randomInt } from "crypto";
import { redisClient } from "../../config/redis";

/**
 * Codigo de canje temporal: para canjear la recompensa no basta con el codigo de cliente (LQ-XXXX),
 * que cualquiera puede saber o adivinar. El cliente genera en su cuenta (con sesion, a la que solo
 * se entra con el codigo que llega a su email) un codigo de 6 cifras que el personal pide al aplicar
 * el canje.
 *
 * - Caduca a los CODE_TTL_MS si nadie lo comprueba; generar otro sustituye al anterior.
 * - Al comprobarlo bien en la tablet (dialogo de descuento) se alarga a VERIFIED_TTL_MS, para que
 *   de tiempo a terminar el pedido y guardarlo, donde se vuelve a comprobar.
 * - Es de un solo uso: se borra al aplicar el canje (consumeRedeemCode).
 * - MAX_ATTEMPTS fallos lo anulan: el cliente tiene que generar otro (no se puede probar a ciegas).
 */
const CODE_TTL_MS = 5 * 60 * 1000;
const VERIFIED_TTL_MS = 60 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const key = (customerId: string) => `canje:codigo:${customerId}`;

export async function issueRedeemCode(customerId: string) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await redisClient.multi().del(key(customerId)).hset(key(customerId), "code", code, "attempts", "0").pexpire(key(customerId), CODE_TTL_MS).exec();
  return { code, expiresAt: new Date(Date.now() + CODE_TTL_MS).toISOString() };
}

/** Lanza un error que se puede enseñar al personal si el codigo no vale; si vale, lo alarga. */
export async function checkRedeemCode(customerId: string, rawCode: string | null | undefined) {
  const code = (rawCode ?? "").replace(/\D/g, "");
  if (!code) throw new Error("Pide al cliente el código de canje de su cuenta (en la web, «Mi cuenta» → «Canjear en el local»)");
  const stored = await redisClient.hget(key(customerId), "code");
  if (!stored) throw new Error("El código de canje ha caducado o ya se usó: el cliente tiene que generar otro en su cuenta");
  if (stored !== code) {
    const attempts = await redisClient.hincrby(key(customerId), "attempts", 1);
    if (attempts >= MAX_ATTEMPTS) {
      await redisClient.del(key(customerId));
      throw new Error("Demasiados intentos fallidos: el código queda anulado y el cliente tiene que generar otro");
    }
    throw new Error(`Código de canje incorrecto (quedan ${MAX_ATTEMPTS - attempts} intentos)`);
  }
  await redisClient.pexpire(key(customerId), VERIFIED_TTL_MS);
}

export async function consumeRedeemCode(customerId: string) {
  await redisClient.del(key(customerId));
}
