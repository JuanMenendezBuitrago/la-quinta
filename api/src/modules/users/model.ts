import { Schema, model, Types } from "mongoose";

/**
 * Version vigente de la politica de tratamiento de datos (fecha de entrada en vigencia).
 * Debe coincidir con la que muestra web/pages/privacidad.vue: si se cambia la politica,
 * se actualizan las dos y a cada cliente se le vuelve a pedir la autorizacion al entrar.
 */
export const PRIVACY_POLICY_VERSION = "2026-09-23";

/** Prueba de la autorizacion del titular (Ley 1581 de 2012, art. 9; Decreto 1377, art. 7). */
export interface PrivacyConsentDoc {
  acceptedAt: Date;
  policyVersion: string;
}

/**
 * Autorizacion aparte, opcional y revocable, para recibir novedades por email (ofertas, eventos).
 * No forma parte de la autorizacion general: sin ella la cuenta funciona igual.
 */
export interface NewsletterConsentDoc {
  acceptedAt: Date;
}

export interface UserDoc {
  _id: Types.ObjectId;
  name: string;
  email?: string;
  emailKey?: string; // buzon del email, para detectar cuentas repetidas (ver emailKey.ts)
  phone?: string;
  customerCode: string; // codigo corto que el cliente enseña en el mostrador
  avatar?: string; // ver avatar.ts
  birthday?: { month: number; day: number }; // sin año; ver birthday.ts
  favoriteMenuItemIds: Types.ObjectId[]; // productos de la carta marcados como favoritos
  privacyConsent?: PrivacyConsentDoc;
  newsletterConsent?: NewsletterConsentDoc;
  // Cuenta suprimida a peticion del titular: se anonimiza (sin nombre, email ni telefono) pero
  // el documento se conserva para que sus pedidos, que hay que guardar por obligaciones
  // contables, sigan apuntando a un cliente. Ver modules/privacy.
  deletedAt?: Date;
  /** Cuenta creada para hacer pruebas: gestion la marca y luego la puede borrar entera (customers/purge.ts). */
  isTest?: boolean;
  /** Al cerrar sesion: las sesiones firmadas antes dejan de valer (ver graphql/context.ts). */
  sessionsValidFrom?: Date;
  createdAt: Date;
}

const userSchema = new Schema<UserDoc>({
  name: { type: String, required: true, trim: true },
  email: { type: String, unique: true, sparse: true, lowercase: true, trim: true },
  // Sin unique: puede haber cuentas repetidas de antes de este campo (entra en la mas antigua).
  emailKey: { type: String, index: true },
  phone: { type: String, unique: true, sparse: true, trim: true },
  customerCode: { type: String, required: true, unique: true },
  avatar: { type: String },
  birthday: {
    type: new Schema(
      { month: { type: Number, required: true, min: 1, max: 12 }, day: { type: Number, required: true, min: 1, max: 31 } },
      { _id: false }
    ),
  },
  favoriteMenuItemIds: { type: [{ type: Schema.Types.ObjectId, ref: "MenuItem" }], default: [] },
  privacyConsent: {
    type: new Schema<PrivacyConsentDoc>(
      { acceptedAt: { type: Date, required: true }, policyVersion: { type: String, required: true } },
      { _id: false }
    ),
  },
  newsletterConsent: {
    type: new Schema<NewsletterConsentDoc>({ acceptedAt: { type: Date, required: true } }, { _id: false }),
  },
  deletedAt: { type: Date },
  isTest: { type: Boolean },
  sessionsValidFrom: { type: Date },
  createdAt: { type: Date, default: () => new Date() },
});

export function hasCurrentConsent(user: Pick<UserDoc, "privacyConsent">) {
  return user.privacyConsent?.policyVersion === PRIVACY_POLICY_VERSION;
}

export const User = model<UserDoc>("User", userSchema);

export type StaffRole = "barra" | "gestion";

export interface StaffUserDoc {
  _id: Types.ObjectId;
  name: string;
  email: string;
  passwordHash: string;
  role: StaffRole;
  avatar?: string; // ver avatar.ts
  // Cuenta desactivada (quien ya no trabaja en el local): no sale en la pantalla de acceso, no
  // puede entrar y su sesion abierta deja de valer. Se desactiva en vez de borrar para no perder
  // el rastro de quien hizo cada ajuste de sellos o canje.
  active: boolean;
  // Cuenta compartida (p. ej. "Gestion La Quinta"): al entrar se elige quien la esta usando, y lo
  // que se hace queda a nombre de esa persona (ver "actor" en el token, users/auth.ts).
  shared: boolean;
  // Permiso extra «Redes sociales» (lo da gestion, en cualquier rol): publicar en las redes del local.
  // Gestion lo tiene siempre; este campo es para el resto (ver hasSocialMedia en graphql/context.ts).
  socialMedia?: boolean;
  // Los tokens firmados antes de esta fecha ya no valen: se pone al cambiar la contraseña, para
  // cerrar las sesiones abiertas (p. ej. si alguien la sabia y por eso se cambia).
  sessionsValidFrom?: Date;
  // Sueldo (solo lo ve y cambia gestion), en pesos como el resto de importes "Cents": por hora
  // normal, por hora extra y las horas normales por semana (lo que pase de ahi, de lunes a
  // domingo, cuenta como extra). Sin hourlyRateCents no se calcula lo que se le debe.
  hourlyRateCents?: number;
  overtimeRateCents?: number;
  weeklyHours?: number;
  // Dia de la ultima paga recibida ("YYYY-MM-DD", hora de la tienda). Sus turnos hasta ese dia,
  // incluido, se dan por pagados (ver modules/shifts).
  lastPaidDate?: string;
  // Pluses (ver modules/payroll): fecha de ingreso ("YYYY-MM-DD", hora de la tienda; sin ella, la de
  // alta de la cuenta) para la antiguedad, y las habilidades que gestion le ha marcado (ids de
  // PayrollSettings.skills; las que ya no estan en la lista se ignoran).
  hireDate?: string;
  skillIds: Types.ObjectId[];
  // Cuando se desactivo la cuenta (las desactivadas antes de este campo no lo tienen).
  deactivatedAt?: Date;
  createdAt: Date;
}

const staffUserSchema = new Schema<StaffUserDoc>({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ["barra", "gestion"], required: true, default: "barra" },
  avatar: { type: String },
  // Las cuentas creadas antes de existir este campo no lo tienen: en las consultas se filtra con
  // { active: { $ne: false } } para contarlas como activas.
  active: { type: Boolean, default: true },
  shared: { type: Boolean, default: false },
  socialMedia: { type: Boolean, default: false },
  sessionsValidFrom: { type: Date },
  hourlyRateCents: { type: Number, min: 0 },
  overtimeRateCents: { type: Number, min: 0 },
  weeklyHours: { type: Number, min: 1, max: 84 },
  lastPaidDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  hireDate: { type: String, match: /^\d{4}-\d{2}-\d{2}$/ },
  skillIds: { type: [Schema.Types.ObjectId], default: [] },
  deactivatedAt: { type: Date },
  createdAt: { type: Date, default: () => new Date() },
});

/** Horas normales por semana si no se indicaron: la jornada maxima legal (Ley 2101, desde jul. 2026). */
export const DEFAULT_WEEKLY_HOURS = 42;

export const StaffUser = model<StaffUserDoc>("StaffUser", staffUserSchema);
