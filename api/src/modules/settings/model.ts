import { Schema, model, Types } from "mongoose";
import { DEFAULT_OPENING_HOURS, OpeningHoursDoc, TIME_PATTERN } from "./openingHours";

const openingHoursSchema = new Schema<OpeningHoursDoc>(
  {
    weekday: { type: Number, required: true, min: 1, max: 7 },
    open: { type: String, required: true, match: TIME_PATTERN },
    close: { type: String, required: true, match: TIME_PATTERN },
  },
  { _id: false }
);

export const DEFAULT_PACKAGING_FEE_CENTS = 1000;
export const DEFAULT_REWARD_THRESHOLD_STAMPS = 10;
// Pesos por euro: solo para enseñar los precios en euros como referencia en «Precios».
export const DEFAULT_COP_PER_EUR = 3800;

// Como se ganan los sellos al cerrar un pedido: unos fijos por pedido, unos por cada producto,
// o uno por cada tantos pesos pagados en productos (sin el recargo por empaque).
export const STAMPS_MODES = ["PEDIDO", "PRODUCTO", "IMPORTE"] as const;
export type StampsMode = (typeof STAMPS_MODES)[number];
export const DEFAULT_STAMPS_RULE = {
  stampsMode: "PRODUCTO" as StampsMode,
  stampsPerOrder: 1,
  stampsPerItem: 1,
  stampsAmountCents: 10_000,
};

// Donde sale la ultima publicacion de Instagram en la portada: como diapositiva del carrusel, entre el
// carrusel y la carta, o al final de la carta.
export const HOME_INSTAGRAM_POSITIONS = ["CARRUSEL", "ARRIBA", "FINAL"] as const;
export type HomeInstagramPosition = (typeof HOME_INSTAGRAM_POSITIONS)[number];

export interface SiteSettingsDoc {
  address?: string;
  addressMapUrl?: string;
  // Enlace para escribir una resena en la ficha de Google (Google Business Profile). Sin el, la
  // cuenta del cliente no invita a dejarla tambien en Google.
  googleReviewUrl?: string;
  // Wifi para los clientes (QR en el panel del personal). Solo lo lee el personal (Query.wifiSettings).
  wifiSsid?: string;
  wifiPassword?: string;
  // Un tramo por dia abierto; el dia que no aparece, la tienda esta cerrada. Las lineas de
  // horario del pie de pagina se generan a partir de aqui (ver scheduleLines).
  openingHours: OpeningHoursDoc[];
  phone?: string;
  email?: string;
  socialInstagram?: string;
  socialFacebook?: string;
  socialTiktok?: string;
  socialWhatsapp?: string;
  // Responsable del tratamiento de datos (Ley 1581): los muestra la politica de privacidad.
  legalName?: string;
  taxId?: string;
  privacyEmail?: string;
  // Solo el personal crea pedidos: los clientes ven la carta y sus pedidos, pero no pueden pedir.
  staffOnlyOrders: boolean;
  // Cola de pedidos: apagada, el personal solo registra pedidos ya servidos y cobrados.
  orderQueueEnabled: boolean;
  // Listado de "Personal": si salen tambien las cuentas desactivadas.
  showInactiveStaff: boolean;
  // Fotos de los productos en la carta publica. Sin ellas, cada producto muestra su descripcion.
  menuPhotosEnabled: boolean;
  // Precios de la carta publica: NORMAL ("$ 5.500"), SIN_SIMBOLO ("5.500") o ABREVIADO ("5,5k").
  menuPriceFormat: "NORMAL" | "SIN_SIMBOLO" | "ABREVIADO";
  // Ultima publicacion de Instagram en la portada (modules/instagram/latest.ts): si sale y donde.
  homeInstagramEnabled: boolean;
  homeInstagramPosition: HomeInstagramPosition;
  // Decoracion de Navidad (guirnalda y nieve). Las fechas las pone la web (useChristmas.ts).
  christmasEnabled: boolean;
  // Recargo fijo por pedido para llevar (personal "Para llevar" y web de recogida), en pesos. 0 = sin recargo.
  packagingFeeCents: number;
  // Pesos por euro, para la referencia en euros de «Precios» (no se usa para cobrar nada).
  copPerEur: number;
  // Boton "Imprimir ticket" del panel (impresora termica por RawBT en la tablet Android).
  ticketPrintingEnabled: boolean;
  // Sellos que hacen falta para canjear la recompensa (y los que se restan al canjearla).
  rewardThresholdStamps: number;
  // Producto de la carta que se lleva gratis al canjear. Sin el: cualquiera (lo elige la barra).
  rewardMenuItemId?: Types.ObjectId | null;
  // Texto libre de la recompensa ("un café a elegir") cuando no es un producto de la carta.
  // Solo se enseña: el canje vale para cualquier producto. null: "un producto".
  rewardText?: string | null;
  // Sellos por foto publicada que puede sumar cada tarjeta. null: sin tope.
  maxPhotoStampsPerCard?: number | null;
  // Como se ganan (ver STAMPS_MODES). Solo cuenta el valor del modo elegido; los otros se guardan
  // para no perderlos al cambiar de modo.
  stampsMode: StampsMode;
  stampsPerOrder: number;
  stampsPerItem: number;
  // Modo PRODUCTO: categorias de la carta cuyos productos suman sellos. Sin valor (configuraciones
  // de antes de existir): todas.
  stampsCategoryIds?: Types.ObjectId[] | null;
  // Pesos pagados en productos por cada sello (modo IMPORTE).
  stampsAmountCents: number;
}

// Documento unico (singleton): siempre se lee/escribe con un findOneAndUpdate sin filtro,
// nunca por id (ver settings/resolvers.ts). Los valores por defecto son los que ya llevaba
// el footer a mano, para que activar esta seccion no cambie nada hasta que alguien lo edite.
const siteSettingsSchema = new Schema<SiteSettingsDoc>({
  address: { type: String, trim: true, default: "Calle 00 # 00-00\nBarrio Ejemplo, Ciudad" },
  addressMapUrl: { type: String, trim: true },
  googleReviewUrl: { type: String, trim: true },
  wifiSsid: { type: String, trim: true },
  wifiPassword: { type: String },
  openingHours: {
    type: [openingHoursSchema],
    default: () => DEFAULT_OPENING_HOURS.map((h) => ({ ...h })),
  },
  phone: { type: String, trim: true, default: "+57 300 000 0000" },
  email: { type: String, trim: true, default: "hola@laquinta.example" },
  socialInstagram: { type: String, trim: true },
  socialFacebook: { type: String, trim: true },
  socialTiktok: { type: String, trim: true },
  socialWhatsapp: { type: String, trim: true },
  legalName: { type: String, trim: true },
  taxId: { type: String, trim: true },
  privacyEmail: { type: String, trim: true, lowercase: true },
  staffOnlyOrders: { type: Boolean, default: false },
  orderQueueEnabled: { type: Boolean, default: true },
  showInactiveStaff: { type: Boolean, default: true },
  menuPhotosEnabled: { type: Boolean, default: true },
  menuPriceFormat: { type: String, enum: ["NORMAL", "SIN_SIMBOLO", "ABREVIADO"], default: "ABREVIADO" },
  homeInstagramEnabled: { type: Boolean, default: false },
  homeInstagramPosition: { type: String, enum: HOME_INSTAGRAM_POSITIONS, default: "FINAL" },
  christmasEnabled: { type: Boolean, default: true },
  packagingFeeCents: { type: Number, default: DEFAULT_PACKAGING_FEE_CENTS, min: 0 },
  copPerEur: { type: Number, default: DEFAULT_COP_PER_EUR, min: 1 },
  ticketPrintingEnabled: { type: Boolean, default: false },
  rewardThresholdStamps: { type: Number, default: DEFAULT_REWARD_THRESHOLD_STAMPS, min: 1 },
  rewardMenuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", default: null },
  rewardText: { type: String, default: null, trim: true, maxlength: 60 },
  maxPhotoStampsPerCard: { type: Number, default: null, min: 0 },
  stampsMode: { type: String, enum: STAMPS_MODES, default: DEFAULT_STAMPS_RULE.stampsMode },
  stampsPerOrder: { type: Number, default: DEFAULT_STAMPS_RULE.stampsPerOrder, min: 1 },
  stampsPerItem: { type: Number, default: DEFAULT_STAMPS_RULE.stampsPerItem, min: 1 },
  stampsCategoryIds: { type: [{ type: Schema.Types.ObjectId, ref: "MenuCategory" }], default: undefined },
  stampsAmountCents: { type: Number, default: DEFAULT_STAMPS_RULE.stampsAmountCents, min: 1 },
});

export const SiteSettings = model<SiteSettingsDoc>("SiteSettings", siteSettingsSchema);
