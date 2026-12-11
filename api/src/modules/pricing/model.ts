import { Schema, model, Types } from "mongoose";

/**
 * Tarifa: foto con nombre de los precios de la carta ("Precios 2026", "Precios 2027"). Una subida de
 * precios es una tarifa PROGRAMADA que entra en vigor en su fecha; al aplicarse pasa a APLICADA y
 * guarda la foto completa de la carta. La ultima APLICADA es la tarifa vigente: los cambios sueltos
 * de precio en "Carta" la mantienen al dia, asi "Precios 2026" queda con los ultimos precios de 2026.
 * Las ofertas "volvemos a los precios de 2026" leen la foto de su tarifa.
 */
export type PriceListStatus = "PROGRAMADA" | "APLICADA" | "CANCELADA";

export interface PriceListItemDoc {
  menuItemId: Types.ObjectId;
  name: string;
  priceCents: number;
  // Precio que tenia al programar la subida (solo informativo: al aplicarla manda priceCents).
  previousCents?: number | null;
}

export interface PriceListOptionDoc {
  groupId: Types.ObjectId;
  optionId: Types.ObjectId;
  name: string; // "Leche: Avena"
  priceDeltaCents: number;
  previousCents?: number | null;
}

export interface PriceListDoc {
  _id: Types.ObjectId;
  name: string;
  status: PriceListStatus;
  effectiveAt: Date;
  // Programada: solo lo que cambia. Aplicada: la carta entera en ese momento.
  items: PriceListItemDoc[];
  options: PriceListOptionDoc[];
  createdByStaffId?: Types.ObjectId | null;
  appliedAt?: Date | null;
  cancelledAt?: Date | null;
  createdAt: Date;
}

const itemSchema = new Schema<PriceListItemDoc>(
  {
    menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", required: true },
    name: { type: String, required: true },
    priceCents: { type: Number, required: true, min: 0 },
    previousCents: { type: Number },
  },
  { _id: false }
);

const optionSchema = new Schema<PriceListOptionDoc>(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "ModifierGroup", required: true },
    optionId: { type: Schema.Types.ObjectId, required: true },
    name: { type: String, required: true },
    priceDeltaCents: { type: Number, required: true, min: 0 },
    previousCents: { type: Number },
  },
  { _id: false }
);

const priceListSchema = new Schema<PriceListDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    status: { type: String, enum: ["PROGRAMADA", "APLICADA", "CANCELADA"], required: true, index: true },
    effectiveAt: { type: Date, required: true, index: true },
    items: { type: [itemSchema], default: [] },
    options: { type: [optionSchema], default: [] },
    createdByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
    appliedAt: { type: Date },
    cancelledAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const PriceList = model<PriceListDoc>("PriceList", priceListSchema);

/** Un cambio de precio: de un producto (menuItemId) o del suplemento de una opcion (optionId). */
export interface PriceChangeDoc {
  _id: Types.ObjectId;
  menuItemId?: Types.ObjectId | null;
  groupId?: Types.ObjectId | null;
  optionId?: Types.ObjectId | null;
  name: string;
  fromCents: number | null; // null: producto u opcion nuevos
  toCents: number;
  at: Date;
  staffId?: Types.ObjectId | null;
  // carta: editado a mano en "Carta"; tarifa: al aplicar una subida.
  source: "carta" | "tarifa";
  priceListId?: Types.ObjectId | null;
}

const priceChangeSchema = new Schema<PriceChangeDoc>({
  menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", index: true },
  groupId: { type: Schema.Types.ObjectId, ref: "ModifierGroup" },
  optionId: { type: Schema.Types.ObjectId, index: true, sparse: true },
  name: { type: String, required: true },
  fromCents: { type: Number, default: null },
  toCents: { type: Number, required: true },
  at: { type: Date, required: true, default: () => new Date(), index: true },
  staffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  source: { type: String, enum: ["carta", "tarifa"], required: true },
  priceListId: { type: Schema.Types.ObjectId, ref: "PriceList" },
});

export const PriceChange = model<PriceChangeDoc>("PriceChange", priceChangeSchema);

/**
 * Oferta por franja: rebaja el precio base de los productos de su alcance los dias y horas que
 * diga (hora de la tienda). Tipos: volver a los precios de una tarifa guardada, un % de descuento o
 * un precio fijo. Los suplementos de las opciones no cambian. Si varias tocan a un producto, gana la
 * mas barata, y nunca sube un precio.
 */
export type OfferKind = "TARIFA" | "PORCENTAJE" | "PRECIO_FIJO";
export type OfferScope = "TODO" | "CATEGORIAS" | "PRODUCTOS";

export interface OfferDoc {
  _id: Types.ObjectId;
  name: string;
  active: boolean;
  kind: OfferKind;
  priceListId?: Types.ObjectId | null;
  percent?: number | null;
  fixedCents?: number | null;
  scope: OfferScope;
  categoryIds: Types.ObjectId[];
  menuItemIds: Types.ObjectId[];
  weekdays: number[]; // 1 = lunes ... 7 = domingo
  from: string; // "08:00"
  to: string; // "11:00" (sin incluir)
  startDate?: string | null; // "2027-01-01", incluido
  endDate?: string | null; // incluido
  createdByStaffId?: Types.ObjectId | null;
  createdAt: Date;
}

const offerSchema = new Schema<OfferDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 60 },
    active: { type: Boolean, required: true, default: true },
    kind: { type: String, enum: ["TARIFA", "PORCENTAJE", "PRECIO_FIJO"], required: true },
    priceListId: { type: Schema.Types.ObjectId, ref: "PriceList" },
    percent: { type: Number },
    fixedCents: { type: Number },
    scope: { type: String, enum: ["TODO", "CATEGORIAS", "PRODUCTOS"], required: true },
    categoryIds: { type: [Schema.Types.ObjectId], default: [] },
    menuItemIds: { type: [Schema.Types.ObjectId], default: [] },
    weekdays: { type: [Number], default: [1, 2, 3, 4, 5, 6, 7] },
    from: { type: String, required: true },
    to: { type: String, required: true },
    startDate: { type: String },
    endDate: { type: String },
    createdByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const Offer = model<OfferDoc>("Offer", offerSchema);

/**
 * Borrador de la propuesta de subida: hay uno como mucho. Guarda los controles, el nombre y la fecha
 * y los precios nuevos de la tabla (con los retoques a mano), junto al precio que tenia cada fila al
 * guardarlo: si alguno cambia despues en "Carta", esa fila se recalcula al abrir el borrador.
 * Se borra al programar o aplicar la subida.
 */
export interface PriceDraftRowDoc {
  id: Types.ObjectId; // menuItemId u optionId
  currentCents: number;
  newCents: number;
}

export interface PriceDraftDoc {
  _id: Types.ObjectId;
  categoryIds: Types.ObjectId[] | null; // null: toda la carta
  percent: number;
  roundTo: number;
  includeOptions: boolean;
  name: string;
  effectiveAt: string; // "2027-01-01T00:00", hora local del formulario
  // Vuelta a los precios de una tarifa anterior (en vez de una subida por %).
  revertPriceListId?: Types.ObjectId | null;
  items: PriceDraftRowDoc[];
  options: PriceDraftRowDoc[];
  updatedByStaffId?: Types.ObjectId | null;
  updatedAt: Date;
}

const draftRowSchema = new Schema<PriceDraftRowDoc>(
  {
    id: { type: Schema.Types.ObjectId, required: true },
    currentCents: { type: Number, required: true },
    newCents: { type: Number, required: true },
  },
  { _id: false }
);

const priceDraftSchema = new Schema<PriceDraftDoc>(
  {
    categoryIds: { type: [Schema.Types.ObjectId], default: null },
    percent: { type: Number, required: true },
    roundTo: { type: Number, required: true },
    includeOptions: { type: Boolean, required: true },
    name: { type: String, trim: true, maxlength: 60, default: "" },
    effectiveAt: { type: String, default: "" },
    revertPriceListId: { type: Schema.Types.ObjectId, ref: "PriceList", default: null },
    items: { type: [draftRowSchema], default: [] },
    options: { type: [draftRowSchema], default: [] },
    updatedByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  },
  { timestamps: { createdAt: false, updatedAt: true } }
);

export const PriceDraft = model<PriceDraftDoc>("PriceDraft", priceDraftSchema);
