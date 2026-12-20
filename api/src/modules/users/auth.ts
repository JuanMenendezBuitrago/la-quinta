import jwt from "jsonwebtoken";
import { emailKey } from "./emailKey";
import bcrypt from "bcryptjs";
import { randomInt } from "crypto";
import { env } from "../../config/env";
import { getTransporter } from "../../config/mailer";
import { redisClient } from "../../config/redis";
import { currentCount, overLimit } from "../../config/rateLimit";
import { Types } from "mongoose";
import { User, StaffUser, StaffRole, StaffUserDoc, PRIVACY_POLICY_VERSION, hasCurrentConsent } from "./model";
import { validBirthday, type Birthday } from "./birthday";

async function sendOtpEmail(to: string, code: string): Promise<void> {
  const mailer = getTransporter();
  if (!mailer) return; // sin SMTP_URL configurada: se queda solo en los logs (ver mas abajo)

  const minutes = Math.round(env.otpTtlSeconds / 60);
  try {
    await mailer.sendMail({
      from: env.smtpFrom,
      to,
      subject: `Tu codigo de acceso: ${code}`,
      text: `Tu codigo de acceso a La Quinta es ${code}. Caduca en ${minutes} minutos.`,
      html: `<p>Tu codigo de acceso a <strong>La Quinta</strong> es:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px;">${code}</p><p>Caduca en ${minutes} minutos.</p>`,
    });
  } catch {
    throw new Error("No se pudo enviar el correo con el codigo. Intentalo de nuevo en unos minutos.");
  }
}

export interface AuthTokenPayload {
  sub: string;
  kind: "customer" | "staff";
  role?: StaffRole;
  // Cuenta compartida: quien la esta usando. Las acciones quedan a su nombre; los permisos son los
  // de la cuenta (sub). Lo valida el contexto GraphQL en cada peticion.
  actor?: string;
  // Gestion viendo el panel con otro rol (p. ej. "barra") para comprobar los permisos: el contexto
  // aplica ese rol en cada peticion mientras la cuenta siga siendo de gestion.
  viewAs?: StaffRole;
  /** Lo pone jsonwebtoken al firmar (segundos). */
  iat?: number;
}

/**
 * Para sessionsValidFrom: el segundo actual, redondeado hacia abajo. iat va en segundos, asi que un
 * token firmado justo despues (el de quien acaba de cambiar su contraseña) sigue valiendo.
 */
export function sessionsCutoff() {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}

export function signToken(payload: AuthTokenPayload): string {
  const options: jwt.SignOptions = { expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"] };
  return jwt.sign(payload, env.jwtSecret, options);
}

export function verifyToken(token: string): AuthTokenPayload | null {
  try {
    return jwt.verify(token, env.jwtSecret) as AuthTokenPayload;
  } catch {
    return null;
  }
}

function otpKey(email: string) {
  return `otp:${emailKey(email)}`;
}

// Intentos con el codigo vigente de ese email: contador aparte (INCR, atomico) para que muchas
// peticiones a la vez no se salten el limite.
function otpAttemptsKey(email: string) {
  return `otp-attempts:${emailKey(email)}`;
}

/**
 * Limites del codigo de acceso de los clientes. Con 6 cifras, sin ellos se podia probar codigos
 * sin parar hasta acertar (unos mil por segundo) y entrar en la cuenta de cualquiera.
 * - Cada codigo admite pocos fallos: luego se invalida y hay que pedir otro.
 * - Pedir codigos: uno por minuto y unos pocos por hora para cada email (que no se pueda
 *   bombardear un buzon), y un tope por IP para quien lo reparte entre muchos emails.
 * - Fallos por IP: frena a quien prueba con muchos emails a la vez.
 */
const OTP_MAX_ATTEMPTS = 5;
const OTP_RESEND_SECONDS = 60;
const OTP_PER_EMAIL_PER_HOUR = 5;
const OTP_REQUESTS_PER_IP = 10;
const OTP_FAILS_PER_IP = 20;
const IP_WINDOW_SECONDS = 15 * 60;

function generateCustomerCode() {
  return `LQ-${randomInt(1000, 9999)}`;
}

// Lo justo para descartar lo que no puede recibir el codigo (un telefono, texto suelto...).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Los clientes entran solo con email: es por donde llega el codigo (no hay envio por SMS). Mismo
 * criterio para pedir el codigo, comprobarlo y buscar o crear la cuenta.
 */
function normalizeEmail(identifier: string) {
  const email = identifier.trim().toLowerCase();
  if (!EMAIL_RE.test(email)) throw new Error("Introduce un email valido");
  return email;
}

/**
 * Cliente de ese buzon, si existe (para no volver a pedir nombre ni autorizacion): con otra
 * etiqueta "+..." o, en Gmail, otros puntos, es la misma cuenta. Si hay varias de antes, la mas antigua.
 */
function customerByEmail(email: string) {
  return User.findOne({ $or: [{ emailKey: emailKey(email) }, { email }] }).sort({ createdAt: 1 });
}

export async function findExistingCustomer(identifier: string) {
  return customerByEmail(normalizeEmail(identifier)).select("_id privacyConsent").lean();
}

/**
 * Que pedir en el paso del codigo: el nombre (cuenta nueva) y la autorizacion de datos. Dice si un
 * email es de un cliente, asi que solo se responde de verdad si se acaba de pedir un codigo para
 * ese email (lo que esta limitado y le avisa por correo): sin eso, cualquiera podria ir probando
 * emails para saber quien es cliente. Si no, la respuesta es la de una cuenta nueva.
 */
export async function loginRequirementsFor(identifier: string) {
  const email = normalizeEmail(identifier);
  if (!(await redisClient.exists(otpKey(email)))) return { askName: true, askPrivacyConsent: true };
  const existing = await findExistingCustomer(email);
  return { askName: !existing, askPrivacyConsent: !(existing && hasCurrentConsent(existing)) };
}

/**
 * Genera un codigo de un solo uso, lo guarda en Redis con caducidad y lo envia por email.
 * En desarrollo el codigo tambien se imprime en consola, para poder probar el flujo
 * aunque SMTP_URL no este configurada todavia.
 */
export async function requestOtp(identifier: string, clientIp: string | null = null): Promise<void> {
  const email = normalizeEmail(identifier);

  // Recien enviado: no se manda otro (ni cuenta para los topes). Sin error: el que le acaba de
  // llegar sigue valiendo, y la web pasa a pedirlo igual (p. ej. si volvio a escribir su email).
  const ttl = await redisClient.ttl(otpKey(email));
  if (ttl > env.otpTtlSeconds - OTP_RESEND_SECONDS) return;
  if (clientIp && (await overLimit(`rl:otp-request:ip:${clientIp}`, OTP_REQUESTS_PER_IP, IP_WINDOW_SECONDS))) {
    throw new Error("Demasiadas solicitudes de código desde esta conexión. Espera unos minutos.");
  }
  if (await overLimit(`rl:otp-request:email:${emailKey(email)}`, OTP_PER_EMAIL_PER_HOUR, 60 * 60)) {
    throw new Error("Has pedido demasiados códigos. Vuelve a intentarlo dentro de un rato.");
  }

  const code = String(randomInt(100000, 999999));
  // Codigo nuevo: los intentos vuelven a empezar.
  await redisClient.multi().set(otpKey(email), code, "EX", env.otpTtlSeconds).del(otpAttemptsKey(email)).exec();

  if (env.nodeEnv !== "production") {
    // eslint-disable-next-line no-console
    console.log(`[otp] codigo para ${email}: ${code} (valido ${env.otpTtlSeconds}s)`);
  }

  try {
    await sendOtpEmail(email, code);
  } catch (err) {
    // Sin correo no hay codigo que esperar: que se pueda pedir otro sin esperar el minuto.
    await redisClient.del(otpKey(email));
    throw err;
  }
}

export async function verifyOtpAndIssueToken(
  identifier: string,
  code: string,
  name?: string,
  acceptPrivacyPolicy = false,
  subscribeNewsletter = false,
  clientIp: string | null = null,
  birthdayInput: Birthday | null = null
): Promise<{ token: string; user: InstanceType<typeof User> }> {
  const email = normalizeEmail(identifier);
  // Antes de mirar el codigo: una fecha imposible no gasta un intento.
  const birthday = birthdayInput ? validBirthday(birthdayInput.month, birthdayInput.day) : null;
  const ipFailsKey = clientIp ? `rl:otp-fail:ip:${clientIp}` : null;
  if (ipFailsKey && (await currentCount(ipFailsKey)) >= OTP_FAILS_PER_IP) {
    throw new Error("Demasiados intentos fallidos desde esta conexión. Espera unos minutos.");
  }
  const fail = async (message = "Codigo invalido o caducado") => {
    if (ipFailsKey) await overLimit(ipFailsKey, OTP_FAILS_PER_IP, IP_WINDOW_SECONDS);
    return new Error(message);
  };

  const stored = await redisClient.get(otpKey(email));
  if (!stored) throw await fail();

  // Se cuenta el intento antes de comparar: con el codigo ya agotado ni se mira si acierta.
  const counted = await redisClient.multi().incr(otpAttemptsKey(email)).expire(otpAttemptsKey(email), env.otpTtlSeconds, "NX").exec();
  const attempts = Number(counted?.[0]?.[1] ?? OTP_MAX_ATTEMPTS + 1);
  if (attempts > OTP_MAX_ATTEMPTS) {
    await redisClient.del(otpKey(email), otpAttemptsKey(email));
    throw await fail("Demasiados intentos con este código. Pide uno nuevo.");
  }
  if (stored !== code.trim()) {
    if (attempts === OTP_MAX_ATTEMPTS) {
      await redisClient.del(otpKey(email), otpAttemptsKey(email));
      throw await fail("Código incorrecto. Has agotado los intentos: pide un código nuevo.");
    }
    throw await fail();
  }

  let user = await customerByEmail(email);

  // Sin autorizacion expresa no se crea la cuenta (ni se deja entrar a quien la tiene de una
  // version anterior de la politica). El codigo no se consume, para poder reintentar.
  if (!(user && hasCurrentConsent(user)) && !acceptPrivacyPolicy) {
    // El codigo era bueno: ese intento no cuenta.
    await redisClient.decr(otpAttemptsKey(email));
    throw new Error("Para continuar tienes que aceptar la politica de tratamiento de datos");
  }
  await redisClient.del(otpKey(email), otpAttemptsKey(email));

  const consent = { acceptedAt: new Date(), policyVersion: PRIVACY_POLICY_VERSION };
  if (!user) {
    user = await User.create({
      email,
      emailKey: emailKey(email),
      name: name?.trim() || "Cliente La Quinta",
      customerCode: generateCustomerCode(),
      privacyConsent: consent,
      // Novedades: casilla aparte y desmarcada en el alta; solo si la marca.
      ...(subscribeNewsletter ? { newsletterConsent: { acceptedAt: consent.acceptedAt } } : {}),
      // Cumpleaños (opcional) solo en el alta: a una cuenta que ya existe no se le cambia aqui.
      ...(birthday ? { birthday } : {}),
    });
  } else if (!hasCurrentConsent(user)) {
    user.privacyConsent = consent;
    await user.save();
  }

  const token = signToken({ sub: user._id.toString(), kind: "customer" });
  return { token, user };
}

/**
 * Limite de intentos al entrar. La pantalla de login lista las cuentas del personal (solo hay que
 * adivinar la contraseña), asi que sin esto se podrian probar sin limite.
 * - Por cuenta y conexion (IP): pocos fallos y un rato de espera. Contarlo solo por cuenta dejaba
 *   que cualquiera bloqueara a un compañero fallando a proposito.
 * - Por cuenta, de todas las conexiones juntas: un tope mas alto, para quien lo reparte entre
 *   muchas IPs. No frena a las conexiones desde las que ya se entro bien en esa cuenta (p. ej. la
 *   tablet del local): si no, cualquiera podia dejar a todo el personal sin poder entrar fallando
 *   a proposito desde fuera.
 * - Por conexion, de todas las cuentas juntas: que una misma IP no vaya probando cuenta tras cuenta.
 * El intento se cuenta antes de comparar (atomico): muchos a la vez no se saltan el limite.
 */
const STAFF_LOGIN_MAX_FAILS = 5;
const STAFF_LOGIN_LOCK_SECONDS = 5 * 60;
const STAFF_LOGIN_MAX_FAILS_ALL = 30;
const STAFF_LOGIN_ALL_WINDOW_SECONDS = 15 * 60;
const STAFF_LOGIN_MAX_FAILS_PER_IP = 20;
const STAFF_LOGIN_TRUSTED_SECONDS = 60 * 24 * 60 * 60;

/** Conexion desde la que ya se entro bien en esa cuenta (los ultimos 60 dias). */
function staffLoginTrustedKey(staffId: string, clientIp: string) {
  return `staff-login-trusted:${staffId}:${clientIp}`;
}

function staffLoginFailsKey(staffId: string, clientIp: string | null) {
  return clientIp ? `staff-login-fails:${staffId}:${clientIp}` : `staff-login-fails:${staffId}`;
}
function staffLoginAllFailsKey(staffId: string) {
  return `staff-login-fails-all:${staffId}`;
}

async function issueStaffToken(staff: StaffUserDoc | null, password: string, clientIp: string | null) {
  if (!staff) throw new Error("Credenciales invalidas");
  const id = staff._id.toString();
  const failsKey = staffLoginFailsKey(id, clientIp);
  const allKey = staffLoginAllFailsKey(id);

  const ipKey = clientIp ? `rl:staff-login-fail:ip:${clientIp}` : null;
  const trusted = clientIp ? (await redisClient.exists(staffLoginTrustedKey(id, clientIp))) === 1 : false;

  const tx = redisClient
    .multi()
    .incr(failsKey)
    .expire(failsKey, STAFF_LOGIN_LOCK_SECONDS, "NX")
    .incr(allKey)
    .expire(allKey, STAFF_LOGIN_ALL_WINDOW_SECONDS, "NX");
  if (ipKey) tx.incr(ipKey).expire(ipKey, STAFF_LOGIN_ALL_WINDOW_SECONDS, "NX");
  const counted = await tx.exec();
  const fails = Number(counted?.[0]?.[1] ?? Infinity);
  const allFails = Number(counted?.[2]?.[1] ?? Infinity);
  const ipFails = ipKey ? Number(counted?.[4]?.[1] ?? Infinity) : 0;
  if (fails > STAFF_LOGIN_MAX_FAILS || (!trusted && allFails > STAFF_LOGIN_MAX_FAILS_ALL) || (!trusted && ipFails > STAFF_LOGIN_MAX_FAILS_PER_IP)) {
    throw new Error("Demasiados intentos fallidos. Espera unos minutos y vuelve a probar.");
  }

  const valid = await bcrypt.compare(password, staff.passwordHash);
  if (!valid) throw new Error("Credenciales invalidas");
  // Despues de la contraseña: asi solo quien la sabe se entera de que la cuenta existe.
  if (staff.active === false) throw new Error("Esta cuenta esta desactivada. Habla con gestion.");

  // Acierto: ese intento no era un fallo, y la conexion queda como conocida para esta cuenta. El
  // contador global no se borra: si no, quien ataca desde fuera lo veria reiniciarse con cada
  // entrada buena del local. Se resta solo este intento.
  const done = redisClient.multi().del(failsKey).decr(allKey);
  if (ipKey) done.decr(ipKey);
  if (clientIp) done.set(staffLoginTrustedKey(id, clientIp), "1", "EX", STAFF_LOGIN_TRUSTED_SECONDS);
  await done.exec();
  return { token: signStaffToken(staff), staff };
}

/**
 * Token del personal; con actorId, el de una cuenta compartida con la persona que la usa; con
 * viewAs, el de gestion viendo el panel con ese rol.
 */
export function signStaffToken(account: Pick<StaffUserDoc, "_id" | "role">, actorId?: string, viewAs?: StaffRole) {
  return signToken({
    sub: account._id.toString(),
    kind: "staff",
    role: account.role,
    ...(actorId ? { actor: actorId } : {}),
    ...(viewAs ? { viewAs } : {}),
  });
}

export async function loginStaff(email: string, password: string, clientIp: string | null = null) {
  return issueStaffToken(await StaffUser.findOne({ email: email.toLowerCase() }), password, clientIp);
}

/** Login eligiendo la cuenta en la lista de la pantalla de acceso (sin escribir el email). */
export async function loginStaffById(id: string, password: string, clientIp: string | null = null) {
  if (!Types.ObjectId.isValid(id)) throw new Error("Credenciales invalidas");
  return issueStaffToken(await StaffUser.findById(id), password, clientIp);
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

/**
 * Contraseña olvidada: codigo de un solo uso al email de la cuenta, y con el una contraseña nueva.
 * La respuesta es la misma exista o no la cuenta (no se dice que emails son del personal).
 */
const STAFF_RESET_TTL_SECONDS = 15 * 60;
const STAFF_RESET_RESEND_SECONDS = 60;
const STAFF_RESET_MAX_ATTEMPTS = 5;
export const STAFF_PASSWORD_MIN_LENGTH = 8;

// Hash en Redis con el codigo y los intentos (HINCRBY, atomico). Antes era un JSON que se leia y se
// volvia a escribir: con muchas peticiones a la vez todas veian 0 fallos y cada una probaba un
// codigo. Clave nueva para no chocar con las de antes (caducan solas en 15 minutos).
function staffResetKey(staffId: string) {
  return `staff-reset-code:${staffId}`;
}
const STAFF_RESET_FAILS_PER_IP = 20;
const STAFF_RESET_IP_WINDOW_SECONDS = 15 * 60;

/** La cuenta por su id (elegida en la lista) o por su email, solo si esta activa. */
async function findStaffForReset(target: { id?: string | null; email?: string | null }) {
  if (target.id) {
    if (!Types.ObjectId.isValid(target.id)) return null;
    return StaffUser.findOne({ _id: target.id, active: { $ne: false } });
  }
  const email = target.email?.trim().toLowerCase();
  return email ? StaffUser.findOne({ email, active: { $ne: false } }) : null;
}

/** "kate@gmail.com" -> "k***@gmail.com": para saber en que buzon mirar sin mostrarlo entero. */
function maskEmail(email: string) {
  const [local, domain] = email.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

/**
 * Envia el codigo y devuelve a que email (enmascarado). Por id (la lista de acceso ya muestra las
 * cuentas) dice null si la cuenta no tiene un email valido; por email responde siempre igual,
 * exista o no, para no desvelar que emails son del personal.
 */
export async function requestStaffPasswordReset(target: { id?: string | null; email?: string | null }) {
  const byEmail = !target.id;
  const typed = target.email?.trim().toLowerCase() ?? "";
  if (byEmail && !EMAIL_RE.test(typed)) throw new Error("Introduce un email valido");
  const answer = byEmail ? maskEmail(typed) : null;

  const staff = await findStaffForReset(target);
  if (!staff || !EMAIL_RE.test(staff.email)) return answer;
  const key = staffResetKey(staff._id.toString());

  // Un codigo por minuto como mucho: reenviar sin parar llenaria el buzon.
  const ttl = await redisClient.ttl(key);
  if (ttl > STAFF_RESET_TTL_SECONDS - STAFF_RESET_RESEND_SECONDS) {
    if (byEmail) return answer;
    throw new Error("Ya te hemos enviado un código hace un momento. Espera un minuto para pedir otro.");
  }

  const code = String(randomInt(100000, 999999));
  await redisClient.multi().del(key).hset(key, "code", code, "attempts", "0").expire(key, STAFF_RESET_TTL_SECONDS).exec();
  if (env.nodeEnv !== "production") {
    // eslint-disable-next-line no-console
    console.log(`[staff-reset] codigo para ${staff.email}: ${code}`);
  }

  const mailer = getTransporter();
  if (mailer) {
    const minutes = Math.round(STAFF_RESET_TTL_SECONDS / 60);
    try {
      await mailer.sendMail({
        from: env.smtpFrom,
        to: staff.email,
        subject: `Cambiar tu contraseña de La Quinta: ${code}`,
        text: `Hola, ${staff.name}. Tu codigo para poner una contraseña nueva en el panel de La Quinta es ${code}. Caduca en ${minutes} minutos. Si no lo has pedido tu, ignora este correo: tu contraseña no cambia.`,
        html: `<p>Hola, ${escapeHtml(staff.name)}.</p><p>Tu codigo para poner una contraseña nueva en el panel de <strong>La Quinta</strong> es:</p><p style="font-size:28px;font-weight:700;letter-spacing:4px;">${code}</p><p>Caduca en ${minutes} minutos. Si no lo has pedido tu, ignora este correo: tu contraseña no cambia.</p>`,
      });
    } catch {
      await redisClient.del(key);
      throw new Error("No se pudo enviar el correo con el codigo. Intentalo de nuevo en unos minutos.");
    }
  }
  return answer ?? maskEmail(staff.email);
}

/** Comprueba el codigo, guarda la contraseña nueva y abre sesion con la cuenta. */
export async function resetStaffPassword(
  target: { id?: string | null; email?: string | null },
  code: string,
  newPassword: string,
  clientIp: string | null = null
) {
  if (newPassword.length < STAFF_PASSWORD_MIN_LENGTH) {
    throw new Error(`La contraseña tiene que tener al menos ${STAFF_PASSWORD_MIN_LENGTH} caracteres`);
  }
  // Fallos desde esta conexion, de todas las cuentas: que no se pueda ir probando codigos.
  const ipFailsKey = clientIp ? `rl:staff-reset-fail:ip:${clientIp}` : null;
  if (ipFailsKey && (await currentCount(ipFailsKey)) >= STAFF_RESET_FAILS_PER_IP) {
    throw new Error("Demasiados intentos fallidos desde esta conexión. Espera unos minutos.");
  }
  const fail = async () => {
    if (ipFailsKey) await overLimit(ipFailsKey, STAFF_RESET_FAILS_PER_IP, STAFF_RESET_IP_WINDOW_SECONDS);
    return new Error("Codigo invalido o caducado");
  };

  const staff = await findStaffForReset(target);
  const key = staff ? staffResetKey(staff._id.toString()) : null;
  const stored = key ? await redisClient.hget(key, "code") : null;
  if (!staff || !key || !stored) throw await fail();

  // El intento se cuenta antes de comparar (HINCRBY, atomico): aunque lleguen muchos a la vez, con
  // cada codigo solo se comparan STAFF_RESET_MAX_ATTEMPTS. EXPIRE NX: si la clave se borro mientras
  // tanto, la que crea HINCRBY tambien caduca (la de verdad conserva su caducidad).
  const counted = await redisClient.multi().hincrby(key, "attempts", 1).expire(key, STAFF_RESET_TTL_SECONDS, "NX").exec();
  const attempts = Number(counted?.[0]?.[1] ?? STAFF_RESET_MAX_ATTEMPTS + 1);
  if (attempts > STAFF_RESET_MAX_ATTEMPTS) {
    await redisClient.del(key);
    throw await fail();
  }
  if (stored !== code.trim()) {
    if (attempts === STAFF_RESET_MAX_ATTEMPTS) await redisClient.del(key);
    throw await fail();
  }
  // Acierto: DEL devuelve cuantas claves borro, asi solo una peticion se lleva el codigo.
  if ((await redisClient.del(key)) !== 1) throw await fail();
  staff.passwordHash = await hashPassword(newPassword);
  // Quien la tuviera (y por eso se cambia) pierde las sesiones abiertas; esta se abre despues.
  staff.sessionsValidFrom = sessionsCutoff();
  await staff.save();
  // Si se habia bloqueado por fallos al entrar, el cambio lo desbloquea.
  const id = staff._id.toString();
  await redisClient.del(staffLoginFailsKey(id, null), staffLoginFailsKey(id, clientIp), staffLoginAllFailsKey(id));
  return { token: signStaffToken(staff), staff };
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
