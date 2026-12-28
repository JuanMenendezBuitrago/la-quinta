import { GraphQLContext, requireStaff } from "../../graphql/context";
import { DEFAULT_COP_PER_EUR, DEFAULT_PACKAGING_FEE_CENTS, DEFAULT_REWARD_THRESHOLD_STAMPS, DEFAULT_STAMPS_RULE, STAMPS_MODES, SiteSettings, StampsMode } from "./model";
import { OPEN_ORDER, Order } from "../orders/model";
import { MenuCategory, MenuItem } from "../menu/model";
import { Types } from "mongoose";
import { OpeningHoursDoc, scheduleLines, validateOpeningHours } from "./openingHours";

// Formatos de los precios de la carta publica (ver menuPriceFormat en el modelo).
const MENU_PRICE_FORMATS = ["NORMAL", "SIN_SIMBOLO", "ABREVIADO"];

// upsert sin filtro: si nadie ha guardado nunca la configuracion, crea el documento con
// los valores por defecto del modelo (los mismos que llevaba el footer a mano) en vez de
// devolver null y obligar al frontend a manejar ese caso.
function loadSettings() {
  return SiteSettings.findOneAndUpdate({}, {}, { upsert: true, new: true, setDefaultsOnInsert: true }).exec();
}

/** Horario de apertura vigente. Lo usa "orders" para validar las horas de recogida. */
export async function getOpeningHours(): Promise<OpeningHoursDoc[]> {
  return (await loadSettings()).openingHours;
}

/** Si esta activo, solo el personal puede crear pedidos. Lo usa "orders" en createOrder. */
export async function staffOnlyOrders(): Promise<boolean> {
  return !!(await loadSettings()).staffOnlyOrders;
}

/** Si la cola de pedidos esta activa. Lo usa "orders" al crear pedidos. */
export async function orderQueueEnabled(): Promise<boolean> {
  return (await loadSettings()).orderQueueEnabled !== false;
}

/** Recargo por empaque vigente. Lo usa "orders" al crear un pedido para llevar. */
export async function packagingFeeCents(): Promise<number> {
  return (await loadSettings()).packagingFeeCents ?? DEFAULT_PACKAGING_FEE_CENTS;
}

/**
 * Sellos para canjear la recompensa. Lo usa "loyalty": al canjear se restan estos, y cambiarlo no
 * toca los sellos ya ganados ni los canjes hechos (al deshacer uno se devuelve lo que se resto).
 */
export async function rewardThresholdStamps(): Promise<number> {
  return (await loadSettings()).rewardThresholdStamps ?? DEFAULT_REWARD_THRESHOLD_STAMPS;
}

/**
 * Producto que se lleva gratis al canjear, o null si vale cualquiera (tambien si se borro de la
 * carta). Lo usa "orders" al aplicar el canje.
 */
export async function rewardMenuItem(doc?: { rewardMenuItemId?: Types.ObjectId | null }): Promise<{ id: string; name: string } | null> {
  const id = (doc ?? (await loadSettings())).rewardMenuItemId;
  if (!id) return null;
  const item = await MenuItem.findById(id).select("name").lean();
  return item ? { id: item._id.toString(), name: item.name } : null;
}

/** Sellos por foto publicada que puede sumar cada tarjeta, o null sin tope. Lo usa "loyalty". */
export async function maxPhotoStampsPerCard(): Promise<number | null> {
  return (await loadSettings()).maxPhotoStampsPerCard ?? null;
}

/** Como se ganan los sellos. Lo usa "loyalty" al cerrar un pedido. */
export async function stampsRule() {
  const doc = await loadSettings();
  return {
    mode: (doc.stampsMode ?? DEFAULT_STAMPS_RULE.stampsMode) as StampsMode,
    perOrder: doc.stampsPerOrder ?? DEFAULT_STAMPS_RULE.stampsPerOrder,
    perItem: doc.stampsPerItem ?? DEFAULT_STAMPS_RULE.stampsPerItem,
    // null: todas las categorias (no se han elegido nunca)
    categoryIds: doc.stampsCategoryIds ? new Set(doc.stampsCategoryIds.map((id) => id.toString())) : null,
    amountCents: doc.stampsAmountCents ?? DEFAULT_STAMPS_RULE.stampsAmountCents,
  };
}

// Topes de cordura de los sellos que se ganan.
const MAX_STAMPS_PER_ORDER_OR_ITEM = 10;
const MIN_STAMPS_AMOUNT_CENTS = 1_000;
const MAX_STAMPS_AMOUNT_CENTS = 1_000_000;

function isIntBetween(value: unknown, min: number, max: number) {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

// Tope de cordura para el recargo (como los importes del cierre de caja).
const MAX_PACKAGING_FEE_CENTS = 100_000;
// Y para los sellos del canje: con mas, la tarjeta de la cuenta del cliente no se podria leer.
const MAX_REWARD_THRESHOLD_STAMPS = 50;
// Y para el cambio a euros (un error de un cero se nota enseguida).
const MIN_COP_PER_EUR = 1_000;
const MAX_COP_PER_EUR = 20_000;

function stampsCategories(ids: Types.ObjectId[]) {
  return MenuCategory.find({ _id: { $in: ids } }).sort({ order: 1, name: 1 }).select("name").lean();
}

const URL_SETTINGS = ["addressMapUrl", "googleReviewUrl", "socialInstagram", "socialFacebook", "socialTiktok", "socialWhatsapp"] as const;

export const settingsResolvers = {
  Query: {
    siteSettings: () => loadSettings(),
    wifiSettings: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx);
      const doc = await loadSettings();
      return { ssid: doc.wifiSsid || null, password: doc.wifiPassword || null };
    },
  },
  SiteSettings: {
    openingHours: (doc: any) => [...doc.openingHours].sort((a: OpeningHoursDoc, b: OpeningHoursDoc) => a.weekday - b.weekday),
    schedule: (doc: any) => scheduleLines(doc.openingHours),
    // Documentos guardados antes de existir el campo: sin valor equivale a desactivado.
    staffOnlyOrders: (doc: any) => !!doc.staffOnlyOrders,
    orderQueueEnabled: (doc: any) => doc.orderQueueEnabled !== false,
    showInactiveStaff: (doc: any) => doc.showInactiveStaff !== false,
    menuPhotosEnabled: (doc: any) => doc.menuPhotosEnabled !== false,
    // Sin valor (guardado antes de existir el campo): abreviado, como se pidio.
    menuPriceFormat: (doc: any) => (MENU_PRICE_FORMATS.includes(doc.menuPriceFormat) ? doc.menuPriceFormat : "ABREVIADO"),
    homeInstagramEnabled: (doc: any) => !!doc.homeInstagramEnabled,
    homeInstagramPosition: (doc: any) => doc.homeInstagramPosition ?? "FINAL",
    christmasEnabled: (doc: any) => doc.christmasEnabled !== false,
    packagingFeeCents: (doc: any) => doc.packagingFeeCents ?? DEFAULT_PACKAGING_FEE_CENTS,
    copPerEur: (doc: any) => doc.copPerEur ?? DEFAULT_COP_PER_EUR,
    ticketPrintingEnabled: (doc: any) => !!doc.ticketPrintingEnabled,
    rewardThresholdStamps: (doc: any) => doc.rewardThresholdStamps ?? DEFAULT_REWARD_THRESHOLD_STAMPS,
    rewardMenuItemId: async (doc: any) => (await rewardMenuItem(doc))?.id ?? null,
    rewardMenuItemName: async (doc: any) => (await rewardMenuItem(doc))?.name ?? null,
    rewardText: (doc: any) => doc.rewardText ?? null,
    maxPhotoStampsPerCard: (doc: any) => doc.maxPhotoStampsPerCard ?? null,
    stampsMode: (doc: any) => doc.stampsMode ?? DEFAULT_STAMPS_RULE.stampsMode,
    stampsPerOrder: (doc: any) => doc.stampsPerOrder ?? DEFAULT_STAMPS_RULE.stampsPerOrder,
    stampsPerItem: (doc: any) => doc.stampsPerItem ?? DEFAULT_STAMPS_RULE.stampsPerItem,
    stampsAmountCents: (doc: any) => doc.stampsAmountCents ?? DEFAULT_STAMPS_RULE.stampsAmountCents,
    // Solo las que siguen existiendo en la carta (una categoria borrada deja de contar).
    stampsCategoryIds: async (doc: any) => (doc.stampsCategoryIds ? (await stampsCategories(doc.stampsCategoryIds)).map((c) => c._id.toString()) : null),
    stampsCategoryNames: async (doc: any) => (doc.stampsCategoryIds ? (await stampsCategories(doc.stampsCategoryIds)).map((c) => c.name) : []),
  },
  Mutation: {
    updateSiteSettings: async (_: unknown, args: { input: Record<string, unknown> }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      // Enlaces del pie de pagina y el de las resenas en Google: solo direcciones web. Un "javascript:..." en un href se
      // ejecutaria al pulsarlo en la pagina de cualquier visitante.
      for (const key of URL_SETTINGS) {
        const value = args.input[key];
        if (value != null && value !== "" && (typeof value !== "string" || !/^https?:\/\/[^\s"'<>]+$/i.test(value.trim()))) {
          throw new Error("Los enlaces (mapa, reseñas en Google y redes sociales) tienen que empezar por https://");
        }
      }
      // Wifi: nombre (hasta 32 caracteres) y contraseña (hasta 63, la de WPA); vacio = sin dato.
      for (const [key, max, what] of [["wifiSsid", 32, "El nombre del wifi"], ["wifiPassword", 63, "La contraseña del wifi"]] as const) {
        const value = args.input[key];
        if (value === undefined) continue;
        if (value !== null && typeof value !== "string") throw new Error(`${what} no es válido`);
        const text = key === "wifiSsid" ? ((value as string | null) ?? "").trim() : ((value as string | null) ?? "");
        if (text.length > max) throw new Error(`${what} puede tener como mucho ${max} caracteres`);
        args.input[key] = text || null;
      }
      if (args.input.openingHours) {
        const problem = validateOpeningHours(args.input.openingHours as OpeningHoursDoc[]);
        if (problem) throw new Error(problem);
      }
      const fee = args.input.packagingFeeCents;
      if (fee != null && (!Number.isInteger(fee) || (fee as number) < 0 || (fee as number) > MAX_PACKAGING_FEE_CENTS)) {
        throw new Error("Recargo por empaque no valido");
      }
      const copPerEur = args.input.copPerEur;
      if (copPerEur != null && !isIntBetween(copPerEur, MIN_COP_PER_EUR, MAX_COP_PER_EUR)) {
        throw new Error(
          `El cambio a euros tiene que estar entre ${MIN_COP_PER_EUR.toLocaleString("es-CO")} y ${MAX_COP_PER_EUR.toLocaleString("es-CO")} pesos por euro`
        );
      }
      const threshold = args.input.rewardThresholdStamps;
      if (
        threshold != null &&
        (!Number.isInteger(threshold) || (threshold as number) < 1 || (threshold as number) > MAX_REWARD_THRESHOLD_STAMPS)
      ) {
        throw new Error(`Los sellos para canjear tienen que ser un número entre 1 y ${MAX_REWARD_THRESHOLD_STAMPS}`);
      }
      const { stampsMode, stampsPerOrder, stampsPerItem, stampsAmountCents } = args.input;
      if (stampsMode != null && !STAMPS_MODES.includes(stampsMode as StampsMode)) {
        throw new Error("Forma de ganar sellos no valida");
      }
      for (const [value, what] of [[stampsPerOrder, "por pedido"], [stampsPerItem, "por producto"]] as const) {
        if (value != null && !isIntBetween(value, 1, MAX_STAMPS_PER_ORDER_OR_ITEM)) {
          throw new Error(`Los sellos ${what} tienen que ser un número entre 1 y ${MAX_STAMPS_PER_ORDER_OR_ITEM}`);
        }
      }
      if (stampsAmountCents != null && !isIntBetween(stampsAmountCents, MIN_STAMPS_AMOUNT_CENTS, MAX_STAMPS_AMOUNT_CENTS)) {
        throw new Error(
          `El importe por sello tiene que estar entre ${MIN_STAMPS_AMOUNT_CENTS.toLocaleString("es-CO")} y ${MAX_STAMPS_AMOUNT_CENTS.toLocaleString("es-CO")} pesos`
        );
      }
      // Tope de sellos por foto: no mas que los de una tarjeta (null = sin tope).
      const maxPhoto = args.input.maxPhotoStampsPerCard;
      if (maxPhoto != null) {
        const card = (threshold as number | null | undefined) ?? (await rewardThresholdStamps());
        if (!isIntBetween(maxPhoto, 0, card)) throw new Error(`Los sellos por foto de cada tarjeta tienen que estar entre 0 y ${card}, o vacío para no poner tope`);
      }
      if (args.input.menuPriceFormat != null && !MENU_PRICE_FORMATS.includes(args.input.menuPriceFormat as string)) {
        throw new Error("Formato de precios no válido");
      }
      // Producto de la recompensa: vacio = cualquiera; si no, uno de la carta.
      if (args.input.rewardMenuItemId !== undefined) {
        const id = args.input.rewardMenuItemId as string | null;
        if (!id) args.input.rewardMenuItemId = null;
        else if (!Types.ObjectId.isValid(id) || !(await MenuItem.exists({ _id: id }))) {
          throw new Error("El producto de la recompensa ya no está en la carta: recarga la página");
        }
      }
      // Texto libre de la recompensa: vacio = null; con producto elegido no hace falta.
      if (args.input.rewardText !== undefined) {
        const text = ((args.input.rewardText as string | null) ?? "").trim().replace(/\s+/g, " ");
        if (text.length > 60) throw new Error("El texto de la recompensa puede tener como mucho 60 caracteres");
        args.input.rewardText = text && !args.input.rewardMenuItemId ? text : null;
      }
      // Modo por producto: al menos una categoria, y que existan en la carta.
      const categoryIds = args.input.stampsCategoryIds;
      if (categoryIds != null) {
        const ids = [...new Set(categoryIds as string[])];
        if (!ids.length) throw new Error("Elige al menos una categoría de productos que sumen sellos");
        if (ids.some((id) => !Types.ObjectId.isValid(id)) || (await MenuCategory.countDocuments({ _id: { $in: ids } })) !== ids.length) {
          throw new Error("Alguna de las categorías elegidas ya no existe en la carta: recarga la página");
        }
        args.input.stampsCategoryIds = ids;
      }
      // Apagar la cola con pedidos dentro los dejaria escondidos, sin forma de entregarlos ni cobrarlos.
      if (args.input.orderQueueEnabled === false) {
        const open = await Order.countDocuments(OPEN_ORDER);
        if (open) {
          throw new Error(
            open === 1
              ? "Queda 1 pedido en la cola: entrégalo y cóbralo, o cancélalo, antes de desactivarla"
              : `Quedan ${open} pedidos en la cola: entrégalos y cóbralos, o cancélalos, antes de desactivarla`
          );
        }
      }
      const update: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(args.input)) {
        // null en un booleano no significa "borrar": se ignora como si no viniera.
        if (
          (key === "staffOnlyOrders" || key === "orderQueueEnabled" || key === "showInactiveStaff" || key === "menuPhotosEnabled" || key === "christmasEnabled" || key === "menuPriceFormat" || key === "homeInstagramEnabled" || key === "homeInstagramPosition" || key === "packagingFeeCents" || key === "copPerEur" || key === "ticketPrintingEnabled" || key === "rewardThresholdStamps" ||
            key === "stampsMode" || key === "stampsPerOrder" || key === "stampsPerItem" || key === "stampsAmountCents" || key === "stampsCategoryIds") &&
          value === null
        ) continue;
        if (value !== undefined) update[key] = value;
      }
      return SiteSettings.findOneAndUpdate({}, update, {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
      });
    },
  },
};
