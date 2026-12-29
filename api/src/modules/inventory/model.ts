import { Schema, model, Types } from "mongoose";

export type SupplyUnit = "g" | "ml" | "ud";
export type StockReason = "compra" | "consumo" | "merma" | "conteo" | "ajuste" | "produccion";

export interface SupplyDoc {
  _id: Types.ObjectId;
  name: string;
  // Nombre sin tildes ni mayusculas: evita "Leche entera" y "leche  Entera" duplicados.
  nameKey: string;
  unit: SupplyUnit; // unidad base: gramos, mililitros o unidades
  category: string;
  minStock: number; // al bajar a este nivel o menos, se avisa al personal
  active: boolean;
  // Cache del saldo: se actualiza con $inc al crear cada movimiento. La fuente de verdad es el
  // ledger (StockMovement); el script recalc-stock lo recalcula si alguna vez se desincroniza.
  stock: number;
  // Precio de referencia para costear las recetas: lo que cuesta un paquete (COP) y cuanto trae
  // (en la unidad base). El coste por g/ml/ud es el cociente. Lo pone Gestion a mano o, con
  // supplierPriceId, se copia de ese precio del proveedor habitual cada vez que cambia.
  packQty?: number | null;
  packPriceCents?: number | null;
  priceUpdatedAt?: Date | null;
  supplierPriceId?: Types.ObjectId | null; // _id del precio, dentro de Supplier.prices
  createdAt: Date;
}

const supplySchema = new Schema<SupplyDoc>({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  nameKey: { type: String, required: true, unique: true },
  unit: { type: String, enum: ["g", "ml", "ud"], required: true },
  category: { type: String, trim: true, maxlength: 40, default: "" },
  minStock: { type: Number, required: true, min: 0, default: 0 },
  active: { type: Boolean, required: true, default: true },
  stock: { type: Number, required: true, default: 0 },
  packQty: { type: Number, min: 0 },
  packPriceCents: { type: Number, min: 0 },
  priceUpdatedAt: { type: Date },
  supplierPriceId: { type: Schema.Types.ObjectId },
  createdAt: { type: Date, default: () => new Date() },
});

export const Supply = model<SupplyDoc>("Supply", supplySchema);

export function supplyNameKey(name: string) {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export interface StockMovementDoc {
  _id: Types.ObjectId;
  supplyId: Types.ObjectId;
  delta: number; // positivo = entra, negativo = sale
  reason: StockReason;
  orderId?: Types.ObjectId; // consumo: pedido entregado que lo gasto
  staffId?: Types.ObjectId; // quien lo registro (todo menos el consumo automatico)
  note?: string;
  countedQty?: number; // conteo: lo que se conto (delta = contado - teorico)
  createdAt: Date;
}

// Ledger como el de sellos (loyalty/model.ts): nunca se edita ni se borra una fila, asi que
// cualquier "por que dice que queda 1 kg" se puede reconstruir movimiento a movimiento.
const stockMovementSchema = new Schema<StockMovementDoc>({
  supplyId: { type: Schema.Types.ObjectId, ref: "Supply", required: true },
  delta: { type: Number, required: true },
  reason: { type: String, enum: ["compra", "consumo", "merma", "conteo", "ajuste", "produccion"], required: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order" },
  staffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  note: { type: String, trim: true, maxlength: 200 },
  countedQty: { type: Number },
  createdAt: { type: Date, default: () => new Date() },
});

stockMovementSchema.index({ supplyId: 1, createdAt: -1 });
// Idempotencia del descuento automatico: un pedido entregado descuenta cada insumo una sola vez,
// aunque el evento se procese dos veces.
stockMovementSchema.index(
  { orderId: 1, supplyId: 1 },
  { unique: true, partialFilterExpression: { reason: "consumo" } }
);

export const StockMovement = model<StockMovementDoc>("StockMovement", stockMovementSchema);

/** Un paso de como se prepara una receta o una elaboracion, con su foto opcional (/uploads/...). */
export interface RecipeStepDoc {
  text: string;
  imageUrl?: string | null;
}

const recipeStepSchema = new Schema<RecipeStepDoc>(
  {
    text: { type: String, default: "" },
    imageUrl: { type: String, default: null },
  },
  { _id: false }
);

export interface RecipeLineDoc {
  supplyId: Types.ObjectId;
  qty: number; // en la unidad base del insumo, por unidad de producto
  onlyTakeaway: boolean; // vasos, tapas...: solo si el pedido es para llevar o recoger
}

export interface RecipeDoc {
  _id: Types.ObjectId;
  menuItemId: Types.ObjectId;
  lines: RecipeLineDoc[];
  // Como se prepara: los pasos en orden y el tiempo estimado (minutos) de una unidad.
  steps: RecipeStepDoc[];
  estimatedMinutes?: number | null;
  updatedAt: Date;
}

// La receta vive en el modulo de inventario (y no dentro de MenuItem) para que la carta no
// dependa del inventario: un producto sin receta simplemente no descuenta nada.
const recipeSchema = new Schema<RecipeDoc>({
  menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", required: true, unique: true },
  lines: {
    type: [
      new Schema<RecipeLineDoc>(
        {
          supplyId: { type: Schema.Types.ObjectId, ref: "Supply", required: true },
          qty: { type: Number, required: true, min: 0 },
          onlyTakeaway: { type: Boolean, required: true, default: false },
        },
        { _id: false }
      ),
    ],
    default: [],
  },
  steps: { type: [recipeStepSchema], default: [] },
  estimatedMinutes: { type: Number, default: null },
  updatedAt: { type: Date, default: () => new Date() },
});

export const Recipe = model<RecipeDoc>("Recipe", recipeSchema);

/**
 * Elaboracion: insumo que se prepara en casa (guacamole, almibar, masa de waffle...) a partir de
 * otros insumos. Sigue siendo un insumo normal con su stock (las recetas de la carta lo descuentan
 * al vender), y esta receta dice que gasta una tanda: al registrar una produccion se restan sus
 * ingredientes y se suma lo producido, todo con movimientos "produccion" en el ledger.
 * Un ingrediente puede ser a su vez una elaboracion (sin ciclos): se gasta de su stock.
 */
export interface PreparationLineDoc {
  supplyId: Types.ObjectId;
  qty: number; // en la unidad base del ingrediente, por tanda
}

export interface PreparationDoc {
  _id: Types.ObjectId;
  supplyId: Types.ObjectId; // el insumo que se produce
  yieldQty: number; // lo que sale de una tanda, en la unidad base del insumo producido
  lines: PreparationLineDoc[];
  // Como se prepara: los pasos en orden y el tiempo estimado (minutos) de una tanda.
  steps: RecipeStepDoc[];
  estimatedMinutes?: number | null;
  updatedAt: Date;
}

const preparationSchema = new Schema<PreparationDoc>({
  supplyId: { type: Schema.Types.ObjectId, ref: "Supply", required: true, unique: true },
  yieldQty: { type: Number, required: true, min: 0 },
  lines: {
    type: [
      new Schema<PreparationLineDoc>(
        {
          supplyId: { type: Schema.Types.ObjectId, ref: "Supply", required: true },
          qty: { type: Number, required: true, min: 0 },
        },
        { _id: false }
      ),
    ],
    default: [],
  },
  steps: { type: [recipeStepSchema], default: [] },
  estimatedMinutes: { type: Number, default: null },
  updatedAt: { type: Date, default: () => new Date() },
});

export const Preparation = model<PreparationDoc>("Preparation", preparationSchema);

/**
 * Que insumo es cada opcion de la carta (Leche "Avena" = insumo "Leche de avena"). Vive aqui,
 * como las recetas, para que la carta no dependa del inventario. Al entregar un pedido con una
 * opcion distinta de la de por defecto:
 * - Sustituye: si la receta lleva el insumo de la opcion por defecto, se cambia por este en la
 *   misma cantidad (un Latte con avena gasta 200 ml de avena en vez de 200 ml de deslactosada).
 * - Anade: si no (adiciones sin opcion por defecto, o jugo "en leche" en vez de agua), se suma
 *   `qty` de este insumo por unidad. Sin qty, no se anade nada.
 */
export interface OptionSupplyDoc {
  _id: Types.ObjectId;
  optionId: Types.ObjectId;
  supplyId: Types.ObjectId;
  qty?: number | null; // en la unidad base del insumo, por unidad de producto
}

const optionSupplySchema = new Schema<OptionSupplyDoc>({
  optionId: { type: Schema.Types.ObjectId, required: true, unique: true },
  supplyId: { type: Schema.Types.ObjectId, ref: "Supply", required: true },
  qty: { type: Number, min: 0 },
});

export const OptionSupply = model<OptionSupplyDoc>("OptionSupply", optionSupplySchema);

export function isDuplicateKeyError(err: unknown) {
  return (err as { code?: number })?.code === 11000;
}
