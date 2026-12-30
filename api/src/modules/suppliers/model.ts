import fs from "fs";
import path from "path";
import { Schema, model, Types } from "mongoose";

/**
 * Proveedores del local (solo gestion): sus datos de contacto, los precios de lo que les compramos
 * y sus archivos (listas de precios en PDF, hojas de calculo, catalogos...). Importes en pesos,
 * como el resto de campos "Cents".
 *
 * Los archivos NO son publicos, a diferencia de las imagenes de /uploads: se guardan en
 * uploads/private/suppliers (index.ts no sirve /uploads/private) y se descargan por
 * GET /uploads/supplier-file/<proveedor>/<archivo> con sesion de gestion.
 */

export const SUPPLIER_FILE_DIR = path.join(__dirname, "../../../uploads/private/suppliers");
fs.mkdirSync(SUPPLIER_FILE_DIR, { recursive: true });

export const MAX_SUPPLIER_FILES = 50;
export const MAX_SUPPLIER_PRICES = 300;
export const SUPPLIER_FILE_MAX_SIZE = 20 * 1024 * 1024;

/**
 * Tipos admitidos, por extension: el tipo que declara el navegador no es fiable (un CSV puede
 * llegar como application/vnd.ms-excel). Al descargar se sirve con el tipo de esta tabla.
 */
export const SUPPLIER_FILE_TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".xls": "application/vnd.ms-excel",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".ods": "application/vnd.oasis.opendocument.spreadsheet",
  ".csv": "text/csv",
  ".doc": "application/msword",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".odt": "application/vnd.oasis.opendocument.text",
  ".txt": "text/plain",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export interface SupplierPriceDoc {
  _id: Types.ObjectId;
  product: string;
  presentation?: string; // "bolsa 1 kg", "caja x 12", "galón"...
  priceCents: number;
  notes?: string;
  previousPriceCents?: number; // precio anterior, si se cambio
  priceUpdatedAt: Date;
  // Insumo del inventario que es este producto y cuanto trae (en la unidad base del insumo): los dos
  // o ninguno. Si es el precio habitual del insumo lo dice Supply.supplierPriceId.
  supplyId?: Types.ObjectId;
  packQty?: number;
}

export interface SupplierFileDoc {
  _id: Types.ObjectId;
  storedName: string; // <uuid>.<ext> dentro de SUPPLIER_FILE_DIR
  fileName: string; // nombre original, para reconocerlo y al descargar
  mimeType: string;
  size: number;
  uploadedAt: Date;
  uploadedByName?: string;
}

/** Que nos vende: mercancia, servicios (mantenimiento, internet, contabilidad...) o las dos cosas. */
export const SUPPLIER_KINDS = ["PRODUCTOS", "SERVICIOS", "AMBOS"] as const;
export type SupplierKind = (typeof SUPPLIER_KINDS)[number];

export interface SupplierDoc {
  _id: Types.ObjectId;
  name: string;
  kind?: SupplierKind; // sin el (los de antes de existir el campo): PRODUCTOS
  contactName?: string;
  phone?: string;
  email?: string;
  notes?: string;
  prices: SupplierPriceDoc[];
  files: SupplierFileDoc[];
  createdAt: Date;
  updatedAt: Date;
}

const priceSchema = new Schema<SupplierPriceDoc>({
  product: { type: String, required: true, trim: true, maxlength: 120 },
  presentation: { type: String, trim: true, maxlength: 60 },
  priceCents: { type: Number, required: true, min: 0 },
  notes: { type: String, trim: true, maxlength: 200 },
  previousPriceCents: { type: Number, min: 0 },
  priceUpdatedAt: { type: Date, required: true, default: () => new Date() },
  supplyId: { type: Schema.Types.ObjectId, ref: "Supply" },
  packQty: { type: Number, min: 0 },
});

const fileSchema = new Schema<SupplierFileDoc>({
  storedName: { type: String, required: true },
  fileName: { type: String, required: true, trim: true, maxlength: 200 },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true, min: 0 },
  uploadedAt: { type: Date, required: true, default: () => new Date() },
  uploadedByName: { type: String, trim: true },
});

const supplierSchema = new Schema<SupplierDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    kind: { type: String, enum: SUPPLIER_KINDS, default: "PRODUCTOS" },
    contactName: { type: String, trim: true, maxlength: 120 },
    phone: { type: String, trim: true, maxlength: 40 },
    email: { type: String, trim: true, lowercase: true, maxlength: 200 },
    notes: { type: String, trim: true, maxlength: 1000 },
    prices: { type: [priceSchema], default: [] },
    files: { type: [fileSchema], default: [] },
  },
  { timestamps: true }
);

export const Supplier = model<SupplierDoc>("Supplier", supplierSchema);

/** Borra del disco un archivo de proveedor (si ya no estaba, no pasa nada). */
export function removeSupplierFile(storedName: string) {
  // basename: el nombre viene de la base de datos, pero que nunca salga de la carpeta.
  fs.rm(path.join(SUPPLIER_FILE_DIR, path.basename(storedName)), { force: true }, () => undefined);
}
