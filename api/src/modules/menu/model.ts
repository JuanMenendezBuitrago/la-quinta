import { Schema, model, Types } from "mongoose";

export interface MenuCategoryDoc {
  _id: Types.ObjectId;
  name: string;
  order: number;
}

const menuCategorySchema = new Schema<MenuCategoryDoc>({
  name: { type: String, required: true, trim: true },
  order: { type: Number, required: true, default: 0 },
});

export const MenuCategory = model<MenuCategoryDoc>("MenuCategory", menuCategorySchema);

/**
 * Personalizaciones reutilizables ("Leche": entera, deslactosada, avena...). Un grupo se asigna a
 * varios productos, asi un cambio de precio o de disponibilidad se hace en un solo sitio.
 */
export interface ModifierOptionDoc {
  _id: Types.ObjectId; // estable: los pedidos y los productos lo referencian
  name: string;
  priceDeltaCents: number; // suplemento sobre el precio del producto (0 = sin recargo)
  available: boolean;
  // Solo en los grupos de un combo: el producto de la carta que es esta opcion (su receta es la que
  // se descuenta del inventario).
  menuItemId?: Types.ObjectId | null;
}

export interface ModifierGroupDoc {
  _id: Types.ObjectId;
  name: string;
  // Cuantas opciones se eligen: "Leche" es min 1 / max 1 (una y solo una).
  minSelect: number;
  maxSelect: number;
  options: ModifierOptionDoc[];
  // Hueco "a elegir" de un combo (p. ej. el cafe del Brunch): lo crea y lo borra el propio combo al
  // guardarlo, y no sale en la lista de personalizaciones.
  comboOf?: Types.ObjectId | null;
}

const modifierOptionSchema = new Schema<ModifierOptionDoc>({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  priceDeltaCents: { type: Number, required: true, min: 0, default: 0 },
  available: { type: Boolean, required: true, default: true },
  menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem" },
});

const modifierGroupSchema = new Schema<ModifierGroupDoc>({
  name: { type: String, required: true, trim: true, maxlength: 60 },
  minSelect: { type: Number, required: true, min: 0, default: 1 },
  maxSelect: { type: Number, required: true, min: 1, default: 1 },
  options: { type: [modifierOptionSchema], default: [] },
  comboOf: { type: Schema.Types.ObjectId, ref: "MenuItem", index: true, sparse: true },
});

export const ModifierGroup = model<ModifierGroupDoc>("ModifierGroup", modifierGroupSchema);

/**
 * Hueco de un combo: un producto fijo (un solo menuItemId) o uno a elegir entre varios. Los de
 * elegir tienen su grupo de personalizacion (groupId), que es como se elige al pedir.
 */
export interface ComboSlotDoc {
  label?: string;
  menuItemIds: Types.ObjectId[];
  quantity: number;
  groupId?: Types.ObjectId | null;
}

/** Grupo asignado a un producto, con la opcion que lleva si no se pide otra (la de su receta). */
export interface MenuItemModifierDoc {
  groupId: Types.ObjectId;
  defaultOptionId?: Types.ObjectId | null;
}

// Tamaño de la casilla en la carta publica (mosaico): columnas x filas 1x1, 2x1, 1x2 y 2x2.
export const TILE_SIZES = ["NORMAL", "ANCHO", "ALTO", "GRANDE"] as const;
export type TileSize = (typeof TILE_SIZES)[number];

export interface MenuItemDoc {
  _id: Types.ObjectId;
  categoryId: Types.ObjectId;
  name: string;
  description?: string;
  priceCents: number;
  allergens: string[];
  available: boolean; // si hay: desmarcado, esta agotado (u oculto) y no se puede pedir
  // Solo se vende dentro de un combo (p. ej. "Media tostada"): no sale suelto en la carta ni en
  // "Tomar pedido", pero se puede poner en un combo y su receta se descuenta.
  onlyInCombos: boolean;
  // Destacado: sale el primero de su categoria, con la etiqueta "Recomendado" en la carta.
  featured: boolean;
  // Lo que ocupa en la carta publica (independiente de destacado). Sin valor: NORMAL.
  tileSize?: TileSize;
  imageUrl?: string;
  // Si imageUrl es una foto de verdad (subida en Carta o Cafe, o una foto de cliente o del personal
  // elegida como principal) y no una de las generadas con IA, que hay que ir sustituyendo.
  realPhoto: boolean;
  // Mas fotos del producto, ademas de la principal (imageUrl), puestas por gestion en Carta. Salen
  // en la ficha del producto, antes de las de clientes. Como mucho MAX_EXTRA_IMAGES.
  extraImageUrls: string[];
  // Video en movimiento de su casilla en la carta (ver photos/tileVideo.ts): recorte y fotograma en
  // /uploads/, y el registro del video aprobado del que salen.
  tileVideo?: { photoId: Types.ObjectId; url: string; posterUrl: string };
  modifiers: MenuItemModifierDoc[];
  // Combo de precio cerrado: los productos que incluye (vacio = producto normal). Al entregarlo se
  // descuentan sus recetas.
  comboItems: ComboSlotDoc[];
  // «Va bien con»: productos que se sugieren al pedir este (en «Tomar pedido» y en el carrito), en
  // orden de preferencia. Los que esten ocultos o agotados no se sugieren.
  pairings: Types.ObjectId[];
  // timestamps de mongoose. Los productos anteriores los tienen rellenados desde el _id (backfillMenuTimestamps).
  createdAt: Date;
  updatedAt: Date;
}

const menuItemModifierSchema = new Schema<MenuItemModifierDoc>(
  {
    groupId: { type: Schema.Types.ObjectId, ref: "ModifierGroup", required: true },
    defaultOptionId: { type: Schema.Types.ObjectId },
  },
  { _id: false }
);

const comboSlotSchema = new Schema<ComboSlotDoc>(
  {
    label: { type: String, trim: true, maxlength: 40 },
    menuItemIds: { type: [Schema.Types.ObjectId], ref: "MenuItem", required: true },
    quantity: { type: Number, required: true, min: 1, default: 1 },
    groupId: { type: Schema.Types.ObjectId, ref: "ModifierGroup" },
  },
  { _id: false }
);

const menuItemSchema = new Schema<MenuItemDoc>({
  categoryId: { type: Schema.Types.ObjectId, ref: "MenuCategory", required: true },
  name: { type: String, required: true, trim: true },
  description: { type: String, trim: true },
  priceCents: { type: Number, required: true, min: 0 },
  allergens: { type: [String], default: [] },
  available: { type: Boolean, default: true },
  onlyInCombos: { type: Boolean, default: false },
  featured: { type: Boolean, default: false },
  tileSize: { type: String, enum: TILE_SIZES, default: "NORMAL" },
  imageUrl: { type: String },
  realPhoto: { type: Boolean, default: false },
  extraImageUrls: { type: [String], default: [] },
  tileVideo: {
    type: new Schema(
      { photoId: { type: Schema.Types.ObjectId, required: true }, url: { type: String, required: true }, posterUrl: { type: String, required: true } },
      { _id: false }
    ),
  },
  modifiers: { type: [menuItemModifierSchema], default: [] },
  comboItems: { type: [comboSlotSchema], default: [] },
  pairings: { type: [Schema.Types.ObjectId], ref: "MenuItem", default: [] },
}, { timestamps: true });

export const MAX_EXTRA_IMAGES = 8;

export const MenuItem = model<MenuItemDoc>("MenuItem", menuItemSchema);

/**
 * Una vez, al aparecer realPhoto: todas las imagenes que habia son las generadas con IA. Los
 * productos sin el campo son los de antes; despues de esto todos lo llevan y no vuelve a hacer nada.
 */
export async function backfillRealPhotos() {
  const { modifiedCount } = await MenuItem.updateMany({ realPhoto: { $exists: false } }, { $set: { realPhoto: false } });
  if (modifiedCount) console.log(`[menu] ${modifiedCount} productos marcados con foto de IA`);
}

/**
 * Una vez, al aparecer los timestamps: los productos de antes reciben como createdAt el momento que
 * guarda su _id (el ObjectId lleva la fecha de creacion), y como updatedAt la misma (no se sabe si se
 * editaron despues). Idempotente: solo toca los que no tienen createdAt.
 */
// timestamps: false: que mongoose no ponga updatedAt = ahora en esta actualizacion.
// updatePipeline: mongoose 9 rechaza las actualizaciones con pipeline (array) si no se piden asi.
export async function backfillMenuTimestamps() {
  const result = await MenuItem.updateMany(
    { createdAt: { $exists: false } },
    [{ $set: { createdAt: { $toDate: "$_id" }, updatedAt: { $ifNull: ["$updatedAt", { $toDate: "$_id" }] } } }],
    { updatePipeline: true, timestamps: false }
  );
  if (result.modifiedCount) console.log(`[menu] fecha de creacion rellenada en ${result.modifiedCount} productos`);
}
