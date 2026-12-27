import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { Schema, model, Types } from "mongoose";

/**
 * Foto que un cliente hace de un producto de un pedido suyo entregado, o que sube alguien del
 * personal (staffId, sin cliente ni pedido) para ir sustituyendo las fotos generadas con IA. Entra
 * pendiente; gestion la aprueba (sale en la ficha del producto, y puede ser su foto principal) o la
 * rechaza (deja de publicarse; el archivo se conserva hasta que quien la envio la borre).
 */
export type PhotoStatus = "PENDIENTE" | "APROBADA" | "RECHAZADA";
// Foto o video (los videos solo los sube el personal; ver photos/video.ts).
export type MediaType = "FOTO" | "VIDEO";
export const PHOTO_STATUSES: PhotoStatus[] = ["PENDIENTE", "APROBADA", "RECHAZADA"];

export interface CustomerPhotoDoc {
  _id: Types.ObjectId;
  // Foto de cliente: customerId y orderId. Del personal: staffId (la persona, tambien en una cuenta compartida).
  customerId?: Types.ObjectId;
  orderId?: Types.ObjectId;
  staffId?: Types.ObjectId;
  menuItemId: Types.ObjectId;
  menuItemName: string; // snapshot, como en las lineas del pedido
  url?: string; // sin valor en las rechazadas antiguas (antes se borraba el archivo al rechazar) y en los videos aun procesandose
  mediaType: MediaType;
  // Videos: fotograma para las miniaturas (jpg en la misma carpeta) y si aun se esta convirtiendo.
  // Mientras se procesa no sale en la moderacion.
  posterUrl?: string;
  processing?: boolean;
  status: PhotoStatus;
  rejectReason?: string;
  // Autorizacion del cliente para publicarla con su nombre e inicial (Ley 1581).
  consentAt: Date;
  consentVersion: string;
  reviewedByStaffId?: Types.ObjectId;
  reviewedAt?: Date;
  // Primera aprobacion: no cambia aunque despues se retire de la carta (cuenta para el bonus del
  // personal, ver payroll/bonuses.ts). Las aprobadas antes de existir el campo usan reviewedAt.
  approvedAt?: Date;
  // Si esta foto dio el sello de "foto aprobada" (uno por producto y pedido).
  stampAwarded: boolean;
  // Copia en /uploads/ hecha al elegirla como foto principal del producto (ver moderateProductPhoto).
  // Sigue siendo la principal mientras el producto tenga esa misma imagen: si gestion la cambia en
  // Carta o elige otra, deja de serlo sin tocar nada aqui.
  mainCopyUrl?: string;
  createdAt: Date;
}

export const PHOTO_UPLOAD_PREFIX = "/uploads/photos/";
// Version del texto de autorizacion que acepta el cliente al enviar (ver ProductPhotoUpload.vue).
export const PHOTO_CONSENT_VERSION = "2026-10-26";
// Que se puede enviar: productos de pedidos entregados hace menos de esto, con estos limites.
export const PHOTO_ORDER_MAX_AGE_DAYS = 30;
export const PHOTOS_PER_ORDER_ITEM = 3;
export const MAX_PENDING_PHOTOS = 10;
// Hasta cuando se le pide la foto en la carta (myPhotoSuggestion): con el pedido aun reciente.
export const PHOTO_SUGGESTION_MAX_AGE_HOURS = 48;
export const PHOTO_REJECT_REASON_MAX = 200;
// Fotos del personal pendientes de revisar a la vez, por persona.
export const MAX_PENDING_STAFF_PHOTOS = 30;
// Lo que sale bajo una foto del personal en la ficha del producto ("Foto de La Quinta").
export const STAFF_PHOTO_AUTHOR_LABEL = "La Quinta";

function requiredUnlessStaff(this: { staffId?: Types.ObjectId }) {
  return !this.staffId;
}

const customerPhotoSchema = new Schema<CustomerPhotoDoc>({
  customerId: { type: Schema.Types.ObjectId, ref: "User", required: requiredUnlessStaff, index: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: requiredUnlessStaff },
  staffId: { type: Schema.Types.ObjectId, ref: "StaffUser", index: true, sparse: true },
  menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", required: true },
  menuItemName: { type: String, required: true },
  url: { type: String },
  mediaType: { type: String, enum: ["FOTO", "VIDEO"], default: "FOTO" },
  posterUrl: { type: String },
  processing: { type: Boolean },
  status: { type: String, enum: PHOTO_STATUSES, default: "PENDIENTE" },
  rejectReason: { type: String, trim: true, maxlength: PHOTO_REJECT_REASON_MAX },
  consentAt: { type: Date, required: true },
  consentVersion: { type: String, required: true },
  reviewedByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  reviewedAt: { type: Date },
  approvedAt: { type: Date },
  stampAwarded: { type: Boolean, default: false },
  mainCopyUrl: { type: String },
  createdAt: { type: Date, default: () => new Date() },
});

// Galeria de un producto (aprobadas, recientes primero) y bandeja de moderacion por estado.
customerPhotoSchema.index({ menuItemId: 1, status: 1, createdAt: -1 });
customerPhotoSchema.index({ status: 1, createdAt: -1 });

export const CustomerPhoto = model<CustomerPhotoDoc>("CustomerPhoto", customerPhotoSchema);

/**
 * Cambia el nombre del archivo de una foto por otro UUID y devuelve su nueva URL (undefined si el
 * archivo ya no estaba). Al rechazar o retirar una foto de la carta, la URL que fue publica deja de
 * funcionar (cachés, enlaces compartidos...), pero el archivo se conserva para quien la envio.
 */
export async function renamePhotoFile(url: string | null | undefined, uploadDir: string) {
  if (!url?.startsWith(PHOTO_UPLOAD_PREFIX)) return undefined;
  const newUrl = `${PHOTO_UPLOAD_PREFIX}${crypto.randomUUID()}${path.extname(url)}`;
  try {
    await fs.rename(path.join(uploadDir, "photos", path.basename(url)), path.join(uploadDir, "photos", path.basename(newUrl)));
    return newUrl;
  } catch {
    return undefined; // ya no existia
  }
}

/** Borra del disco el archivo de una foto de cliente. Nunca lanza (como removeAvatarFile). */
export async function removePhotoFile(url: string | null | undefined, uploadDir: string) {
  if (!url?.startsWith(PHOTO_UPLOAD_PREFIX)) return;
  try {
    await fs.unlink(path.join(uploadDir, "photos", path.basename(url)));
  } catch {
    // ya no existia
  }
}
