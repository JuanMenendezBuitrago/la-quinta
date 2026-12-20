import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Falta la variable de entorno ${name}`);
  }
  return value;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.API_PORT ?? 4000),
  mongoUri: required("MONGO_URI", "mongodb://localhost:27017/laquinta"),
  redisUrl: required("REDIS_URL", "redis://localhost:6379"),
  jwtSecret: required("JWT_SECRET", "dev-secret-cambiame"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "30d",
  otpTtlSeconds: Number(process.env.OTP_TTL_SECONDS ?? 300),
  // Cadena de conexion SMTP completa, p. ej. "smtps://usuario%40gmail.com:contraseña@smtp.gmail.com:465".
  // Si no esta definida, el codigo se imprime en los logs (modo desarrollo) en vez de enviarse.
  smtpUrl: process.env.SMTP_URL || null,
  // Zona horaria de la tienda: horario de apertura, horas de recogida y fechas exportadas.
  storeTimeZone: process.env.STORE_TIME_ZONE || "America/Bogota",
  smtpFrom: process.env.SMTP_FROM ?? '"La Quinta" <no-reply@laquinta.local>',
  // Direccion publica de la web, para los enlaces de los correos (p. ej. darse de baja).
  // Clave de la API de Anthropic (Claude): lee los menus de la competencia (modules/competitors).
  // Sin ella la API funciona igual; solo no se pueden leer menus.
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || null,
  publicSiteUrl: (process.env.PUBLIC_SITE_URL || "http://localhost:3000").replace(/\/$/, ""),
  // Publicacion en Instagram (modules/instagram): app de Meta con inicio de sesion con Facebook para
  // empresas. Sin los tres valores, «Redes sociales» dice que falta configurarlo.
  meta: {
    appId: process.env.META_APP_ID || null,
    appSecret: process.env.META_APP_SECRET || null,
    loginConfigId: process.env.META_LOGIN_CONFIG_ID || null,
  },
  // Exportacion de pedidos entregados a Google Sheets. Si falta alguno de los tres primeros
  // valores, la exportacion queda desactivada (el resto de la API funciona igual).
  googleSheets: {
    spreadsheetId: process.env.GOOGLE_SHEETS_SPREADSHEET_ID || null,
    serviceAccountEmail: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL || null,
    // En .env la clave suele ir en una sola linea con "\n" literales: se restauran los saltos.
    serviceAccountKey: process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY?.replace(/\\n/g, "\n") || null,
    sheetName: process.env.GOOGLE_SHEETS_TAB || "Pedidos", // pedidos entregados
    cancelledSheetName: process.env.GOOGLE_SHEETS_CANCELLED_TAB || "Cancelados",
  },
};
