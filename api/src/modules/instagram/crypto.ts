import crypto from "crypto";
import { env } from "../../config/env";

/**
 * El token de Instagram va cifrado en la base de datos (AES-256-GCM), para que una copia de
 * seguridad que se filtre no sirva para publicar. La clave sale de JWT_SECRET: si se cambia, el
 * token ya no se puede leer y gestion tiene que volver a conectar la cuenta.
 */
const key = crypto.createHash("sha256").update(`instagram-token:${env.jwtSecret}`).digest();

export function encryptToken(token: string) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

/** null si no se puede descifrar (otra clave o dato roto). */
export function decryptToken(stored: string) {
  try {
    const [iv, tag, data] = stored.split(".").map((p) => Buffer.from(p, "base64"));
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
