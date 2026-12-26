/**
 * Entorno de las pruebas con base de datos. Se importa lo primero de cada archivo (antes que nada de
 * src/, que lee la configuracion al cargarse).
 *
 * Nunca toca datos de verdad: solo acepta servidores locales, cada archivo usa una base nueva con
 * nombre propio (que borra al acabar) y quedan desactivados el correo, la hoja de Google, Claude y
 * Meta aunque el .env los tenga configurados.
 */
import { randomBytes } from "crypto";

function onlyLocal(url: string) {
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) throw new Error(`Las pruebas solo usan servidores locales, no "${host}"`);
  return url.replace(/\/$/, "");
}

const mongo = onlyLocal(process.env.TEST_MONGO_URL ?? "mongodb://127.0.0.1:27091");
const dbName = `laquinta_prueba_${randomBytes(6).toString("hex")}`;

Object.assign(process.env, {
  NODE_ENV: "test",
  MONGO_URI: `${mongo}/${dbName}`,
  REDIS_URL: onlyLocal(process.env.TEST_REDIS_URL ?? "redis://127.0.0.1:6391"),
  STORE_TIME_ZONE: "America/Bogota",
  // Vacias (no ausentes): dotenv no pisa las que ya existen.
  SMTP_URL: "",
  ANTHROPIC_API_KEY: "",
  META_APP_ID: "",
  META_APP_SECRET: "",
  GOOGLE_SHEETS_SPREADSHEET_ID: "",
  GOOGLE_SERVICE_ACCOUNT_EMAIL: "",
  GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY: "",
});

export const TEST_DB = dbName;
