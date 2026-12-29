import { Schema, model, Types } from "mongoose";
import type { SupplyDoc, SupplyUnit } from "../inventory/model";
import type { SupplierDoc, SupplierPriceDoc } from "../suppliers/model";

/**
 * Historial de lo que cuestan las cosas: cada vez que un proveedor cambia un precio y cada vez que
 * cambia el coste de un insumo. No se edita; `reviewedAt` dice si gestion ya vio esa subida.
 *
 * precio: el proveedor cambio lo que cobra. habitual: el insumo pasa a costearse con otro proveedor
 * (o se corrige lo que trae el paquete). manual: precio de referencia cambiado en Inventario.
 */
export type CostChangeKind = "precio" | "habitual" | "manual";

export interface CostChangeDoc {
  _id: Types.ObjectId;
  kind: CostChangeKind;
  at: Date;
  // Cambio el coste del insumo (y el de sus recetas): lo manual, el habitual y sus precios.
  affectsCost: boolean;
  supplyId?: Types.ObjectId; // sin el: precio de proveedor sin enlazar
  supplyName?: string;
  unit?: SupplyUnit;
  supplierId?: Types.ObjectId;
  supplierName?: string;
  priceId?: Types.ObjectId;
  product?: string;
  fromCents: number;
  toCents: number;
  // Lo que trae el paquete, en la unidad del insumo.
  fromQty?: number;
  toQty?: number;
  reviewedAt?: Date;
}

const costChangeSchema = new Schema<CostChangeDoc>({
  kind: { type: String, enum: ["precio", "habitual", "manual"], required: true },
  at: { type: Date, required: true, default: () => new Date(), index: true },
  affectsCost: { type: Boolean, required: true },
  supplyId: { type: Schema.Types.ObjectId, ref: "Supply" },
  supplyName: { type: String },
  unit: { type: String, enum: ["g", "ml", "ud"] },
  supplierId: { type: Schema.Types.ObjectId, ref: "Supplier" },
  supplierName: { type: String },
  priceId: { type: Schema.Types.ObjectId },
  product: { type: String },
  fromCents: { type: Number, required: true },
  toCents: { type: Number, required: true },
  fromQty: { type: Number },
  toQty: { type: Number },
  reviewedAt: { type: Date },
});
costChangeSchema.index({ supplyId: 1, at: 1 });

export const CostChange = model<CostChangeDoc>("CostChange", costChangeSchema);

type Reference = Pick<SupplyDoc, "packPriceCents" | "packQty">;

/** Un proveedor cambio un precio. `main`: es el que fija el coste de su insumo. */
export async function recordOfferChange(supplier: Pick<SupplierDoc, "_id" | "name">, price: SupplierPriceDoc, fromCents: number, main: boolean) {
  const supply = price.supplyId
    ? await model<SupplyDoc>("Supply").findById(price.supplyId).select("name unit").lean<Pick<SupplyDoc, "_id" | "name" | "unit">>()
    : null;
  await CostChange.create({
    kind: "precio",
    affectsCost: main,
    ...(supply ? { supplyId: supply._id, supplyName: supply.name, unit: supply.unit, fromQty: price.packQty, toQty: price.packQty } : {}),
    supplierId: supplier._id,
    supplierName: supplier.name,
    priceId: price._id,
    product: price.product,
    fromCents,
    toCents: price.priceCents,
  });
}

/** El coste de un insumo cambio sin que su proveedor cambiara el precio. Sin coste antes o despues, no hay con que comparar. */
export async function recordCostChange(
  kind: "habitual" | "manual",
  before: Pick<SupplyDoc, "_id" | "name" | "unit"> & Reference,
  after: Reference,
  offer?: { doc: Pick<SupplierDoc, "_id" | "name">; price: SupplierPriceDoc }
) {
  if (!before.packPriceCents || !before.packQty || !after.packPriceCents || !after.packQty) return;
  if (before.packPriceCents * after.packQty === after.packPriceCents * before.packQty) return; // cuesta lo mismo por unidad
  await CostChange.create({
    kind,
    affectsCost: true,
    supplyId: before._id,
    supplyName: before.name,
    unit: before.unit,
    ...(offer ? { supplierId: offer.doc._id, supplierName: offer.doc.name, priceId: offer.price._id, product: offer.price.product } : {}),
    fromCents: before.packPriceCents,
    toCents: after.packPriceCents,
    fromQty: before.packQty,
    toQty: after.packQty,
  });
}
