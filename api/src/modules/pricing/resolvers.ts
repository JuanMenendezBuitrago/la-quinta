import { Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { MenuCategory, MenuItem, ModifierGroup } from "../menu/model";
import { StaffUser } from "../users/model";
import { Offer, OfferDoc, OfferKind, OfferScope, PriceChange, PriceChangeDoc, PriceDraft, PriceDraftDoc, PriceDraftRowDoc, PriceList, PriceListDoc } from "./model";
import { AppliedOffer, bestOffer, invalidateOffers, menuOffers, nextOfferChange, offerRunningNow, toMinutes } from "./effective";
import { currentPriceList, optionLabel } from "./history";
import { applyDuePriceLists } from "./apply";
import { menuEngineering } from "./engineering";

const ROUNDINGS = [1, 100, 500, 1000];
const MAX_PRICE_CENTS = 10_000_000;
const MAX_DAYS_AHEAD = 400;

interface PriceIncreaseInput {
  categoryIds?: string[] | null;
  percent: number;
  roundTo: number;
  includeOptions: boolean;
}

interface PriceListInput {
  name: string;
  effectiveAt: string;
  applyNow?: boolean | null;
  items: { menuItemId: string; priceCents: number }[];
  options: { optionId: string; priceDeltaCents: number }[];
}

/** Precio subido un %, redondeado hacia arriba al multiplo elegido. */
export function raisePrice(cents: number, percent: number, roundTo: number) {
  if (cents <= 0) return cents;
  // El redondeo de coma flotante (2000 * 1.1 = 2200.0000000000005) no debe saltar al siguiente.
  const raw = Math.round(cents * (1 + percent / 100) * 1000) / 1000;
  return Math.max(0, Math.ceil(raw / roundTo) * roundTo);
}

async function staffNameOf(id: unknown) {
  if (!id) return null;
  const who = await StaffUser.findById(id).select("name").lean();
  return who?.name ?? null;
}

function validPrice(cents: number, label: string) {
  if (!Number.isInteger(cents) || cents < 0 || cents > MAX_PRICE_CENTS) throw new Error(`Precio no valido en "${label}"`);
}

interface PriceDraftRowInput {
  id: string;
  currentCents: number;
  newCents: number;
}

interface PriceDraftInput {
  categoryIds?: string[] | null;
  percent: number;
  roundTo: number;
  includeOptions: boolean;
  name: string;
  effectiveAt: string;
  revertPriceListId?: string | null;
  items: PriceDraftRowInput[];
  options: PriceDraftRowInput[];
}

const MAX_DRAFT_ROWS = 2000;

/** Filas del borrador: los precios a medio escribir se guardan igual, pero tienen que ser numeros validos. */
function draftRows(rows: PriceDraftRowInput[]) {
  if (rows.length > MAX_DRAFT_ROWS) throw new Error("El borrador es demasiado grande");
  return rows.map((r) => {
    if (!Types.ObjectId.isValid(r.id)) throw new Error("Fila no valida en el borrador");
    validPrice(r.currentCents, "el borrador");
    validPrice(r.newCents, "el borrador");
    return { id: new Types.ObjectId(r.id), currentCents: r.currentCents, newCents: r.newCents };
  });
}

interface OfferInput {
  name: string;
  active: boolean;
  kind: string;
  priceListId?: string | null;
  percent?: number | null;
  fixedCents?: number | null;
  scope: string;
  categoryIds?: string[] | null;
  menuItemIds?: string[] | null;
  weekdays: number[];
  from: string;
  to: string;
  startDate?: string | null;
  endDate?: string | null;
}

const KINDS: OfferKind[] = ["TARIFA", "PORCENTAJE", "PRECIO_FIJO"];
const SCOPES: OfferScope[] = ["TODO", "CATEGORIAS", "PRODUCTOS"];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Valida una oferta y la deja lista para guardar (solo los campos de su tipo y su alcance). */
async function offerData(input: OfferInput) {
  const name = input.name.trim();
  if (!name) throw new Error("La oferta necesita un nombre");
  if (name.length > 60) throw new Error("El nombre es demasiado largo");
  const kind = input.kind as OfferKind;
  if (!KINDS.includes(kind)) throw new Error("Tipo de oferta no valido");
  const scope = input.scope as OfferScope;
  if (!SCOPES.includes(scope)) throw new Error("Alcance no valido");

  let priceListId: Types.ObjectId | null = null;
  let percent: number | null = null;
  let fixedCents: number | null = null;
  if (kind === "TARIFA") {
    const list = input.priceListId ? await PriceList.findById(input.priceListId).select("status").lean() : null;
    if (!list || list.status !== "APLICADA") throw new Error("Elige una tarifa ya aplicada");
    priceListId = list._id;
  } else if (kind === "PORCENTAJE") {
    percent = Number(input.percent);
    if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) throw new Error("El descuento tiene que estar entre 1 % y 99 %");
  } else {
    fixedCents = Number(input.fixedCents);
    validPrice(fixedCents, name);
  }

  const categoryIds = scope === "CATEGORIAS" ? [...new Set(input.categoryIds ?? [])] : [];
  const menuItemIds = scope === "PRODUCTOS" ? [...new Set(input.menuItemIds ?? [])] : [];
  if (scope === "CATEGORIAS") {
    if (!categoryIds.length) throw new Error("Elige al menos una categoria");
    if ((await MenuCategory.countDocuments({ _id: { $in: categoryIds } })) !== categoryIds.length) throw new Error("Categoria no encontrada");
  }
  if (scope === "PRODUCTOS") {
    if (!menuItemIds.length) throw new Error("Elige al menos un producto");
    if ((await MenuItem.countDocuments({ _id: { $in: menuItemIds } })) !== menuItemIds.length) throw new Error("Producto no encontrado");
  }

  const weekdays = [...new Set(input.weekdays)].sort();
  if (!weekdays.length || weekdays.some((d) => !Number.isInteger(d) || d < 1 || d > 7)) throw new Error("Elige al menos un dia");
  if (!TIME.test(input.from) || !TIME.test(input.to)) throw new Error("Hora no valida");
  if (toMinutes(input.from) >= toMinutes(input.to)) throw new Error("La hora de fin tiene que ser posterior a la de inicio");
  const startDate = input.startDate || null;
  const endDate = input.endDate || null;
  if ((startDate && !DATE.test(startDate)) || (endDate && !DATE.test(endDate))) throw new Error("Fecha no valida");
  if (startDate && endDate && startDate > endDate) throw new Error("La fecha de fin es anterior a la de inicio");

  return {
    name,
    active: !!input.active,
    kind,
    priceListId,
    percent,
    fixedCents,
    scope,
    categoryIds: categoryIds.map((id) => new Types.ObjectId(id)),
    menuItemIds: menuItemIds.map((id) => new Types.ObjectId(id)),
    weekdays,
    from: input.from,
    to: input.to,
    startDate,
    endDate,
  };
}

/** Productos de la carta (o de unas categorias) en el orden de la carta, con el nombre de su categoria. */
async function itemsInMenuOrder(categoryIds?: string[] | null) {
  const [categories, items] = await Promise.all([
    MenuCategory.find().sort({ order: 1 }).lean(),
    MenuItem.find(categoryIds ? { categoryId: { $in: categoryIds } } : {})
      .select("name priceCents categoryId modifiers")
      .lean(),
  ]);
  const order = new Map(categories.map((c, i) => [c._id.toString(), i]));
  items.sort(
    (a, b) =>
      (order.get(a.categoryId.toString()) ?? 999) - (order.get(b.categoryId.toString()) ?? 999) ||
      a.name.localeCompare(b.name, "es")
  );
  const categoryName = (id: Types.ObjectId) => categories.find((c) => c._id.equals(id))?.name ?? null;
  return { items, categoryName };
}

// Las tres columnas de oferta de un producto salen de una sola consulta por producto y peticion.
const offerOf = new WeakMap<object, Promise<AppliedOffer | null>>();
function itemOffer(doc: any) {
  let found = offerOf.get(doc);
  if (!found) {
    found = doc.categoryId && typeof doc.priceCents === "number" ? bestOffer(doc) : Promise.resolve(null);
    offerOf.set(doc, found);
  }
  return found;
}

export const pricingResolvers = {
  MenuItem: {
    offerPriceCents: async (doc: any) => (await itemOffer(doc))?.priceCents ?? null,
    offerName: async (doc: any) => (await itemOffer(doc))?.name ?? null,
    offerEndsAt: async (doc: any) => (await itemOffer(doc))?.endsAt.toISOString() ?? null,
  },
  Offer: {
    id: (d: OfferDoc) => d._id.toString(),
    priceListName: async (d: OfferDoc) => {
      if (!d.priceListId) return null;
      const list = await PriceList.findById(d.priceListId).select("name").lean();
      return list?.name ?? null;
    },
    categoryIds: (d: OfferDoc) => d.categoryIds.map(String),
    menuItemIds: (d: OfferDoc) => d.menuItemIds.map(String),
    runningNow: (d: OfferDoc) => offerRunningNow(d),
  },
  PriceList: {
    id: (d: PriceListDoc) => d._id.toString(),
    effectiveAt: (d: PriceListDoc) => d.effectiveAt.toISOString(),
    appliedAt: (d: PriceListDoc) => d.appliedAt?.toISOString() ?? null,
    createdAt: (d: PriceListDoc) => (d.createdAt ?? d.effectiveAt).toISOString(),
    createdByName: (d: PriceListDoc) => staffNameOf(d.createdByStaffId),
    current: async (d: PriceListDoc) => {
      if (d.status !== "APLICADA") return false;
      const current = await currentPriceList().select("_id").lean();
      return !!current && current._id.equals(d._id);
    },
  },
  PriceDraft: {
    categoryIds: (d: PriceDraftDoc) => d.categoryIds?.map(String) ?? null,
    items: (d: PriceDraftDoc) => d.items.map((r: PriceDraftRowDoc) => ({ ...r, id: r.id.toString() })),
    options: (d: PriceDraftDoc) => d.options.map((r: PriceDraftRowDoc) => ({ ...r, id: r.id.toString() })),
    updatedAt: (d: PriceDraftDoc) => d.updatedAt.toISOString(),
    updatedByName: (d: PriceDraftDoc) => staffNameOf(d.updatedByStaffId),
    revertPriceListId: (d: PriceDraftDoc) => d.revertPriceListId?.toString() ?? null,
    revertPriceListName: async (d: PriceDraftDoc) => {
      if (!d.revertPriceListId) return null;
      const list = await PriceList.findById(d.revertPriceListId).select("name").lean();
      return list?.name ?? null;
    },
  },
  PriceChange: {
    id: (d: PriceChangeDoc) => d._id.toString(),
    at: (d: PriceChangeDoc) => d.at.toISOString(),
    staffName: (d: PriceChangeDoc) => staffNameOf(d.staffId),
    priceListName: async (d: PriceChangeDoc) => {
      if (!d.priceListId) return null;
      const list = await PriceList.findById(d.priceListId).select("name").lean();
      return list?.name ?? null;
    },
  },
  Query: {
    menuPricesChangeAt: async () => (await nextOfferChange())?.toISOString() ?? null,
    // Publica, como la carta: solo lo que el cliente ve anunciado.
    menuOffers: async () =>
      (await menuOffers()).map(({ offer, runningNow, endsAt, nextStartAt }) => ({
        name: offer.name,
        runningNow,
        endsAt: endsAt?.toISOString() ?? null,
        nextStartAt: nextStartAt?.toISOString() ?? null,
        weekdays: offer.weekdays,
        from: offer.from,
        to: offer.to,
        startDate: offer.startDate ?? null,
        endDate: offer.endDate ?? null,
      })),
    offers: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return Offer.find().sort({ active: -1, createdAt: -1 }).lean();
    },
    priceLists: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return PriceList.find().sort({ effectiveAt: -1, createdAt: -1 }).lean();
    },
    menuEngineering: async (_: unknown, args: { days: number }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return menuEngineering(args.days, ctx);
    },
    priceRevertPreview: async (_: unknown, args: { priceListId: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const list = Types.ObjectId.isValid(args.priceListId) ? await PriceList.findById(args.priceListId).lean() : null;
      if (!list || list.status !== "APLICADA") throw new Error("Solo se puede volver a una tarifa ya aplicada");
      const itemPrice = new Map(list.items.map((i) => [i.menuItemId.toString(), i.priceCents]));
      const optionPrice = new Map(list.options.map((o) => [o.optionId.toString(), o.priceDeltaCents]));

      const [{ items, categoryName }, groups] = await Promise.all([
        itemsInMenuOrder(),
        ModifierGroup.find({ comboOf: null }).sort({ name: 1 }).lean(),
      ]);
      return {
        items: items.map((i) => ({
          menuItemId: i._id.toString(),
          name: i.name,
          categoryName: categoryName(i.categoryId),
          currentCents: i.priceCents,
          newCents: itemPrice.get(i._id.toString()) ?? i.priceCents,
        })),
        // Suplementos con precio ahora o en la tarifa (los que son 0 en las dos no pintan nada).
        options: groups.flatMap((g) =>
          g.options
            .map((o) => ({
              groupId: g._id.toString(),
              optionId: o._id.toString(),
              name: optionLabel(g.name, o.name),
              currentCents: o.priceDeltaCents,
              newCents: optionPrice.get(o._id.toString()) ?? o.priceDeltaCents,
            }))
            .filter((o) => o.currentCents > 0 || o.newCents > 0)
        ),
      };
    },
    priceHistory: async (
      _: unknown,
      args: { menuItemId?: string | null; optionId?: string | null; limit?: number | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      const filter: Record<string, unknown> = {};
      if (args.menuItemId) filter.menuItemId = new Types.ObjectId(args.menuItemId);
      if (args.optionId) filter.optionId = new Types.ObjectId(args.optionId);
      const limit = Math.min(Math.max(args.limit ?? 200, 1), 500);
      return PriceChange.find(filter).sort({ at: -1, _id: -1 }).limit(limit).lean();
    },
    priceDraft: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return PriceDraft.findOne().sort({ updatedAt: -1 }).lean();
    },
    pricePreview: async (_: unknown, args: { input: PriceIncreaseInput }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const { categoryIds, percent, roundTo, includeOptions } = args.input;
      if (!Number.isFinite(percent) || percent < -50 || percent > 100) throw new Error("La subida tiene que estar entre -50 % y 100 %");
      if (!ROUNDINGS.includes(roundTo)) throw new Error("Redondeo no valido");
      if (categoryIds && !categoryIds.length) throw new Error("Elige al menos una categoria");

      const { items, categoryName } = await itemsInMenuOrder(categoryIds);

      let options: { groupId: string; optionId: string; name: string; currentCents: number; newCents: number }[] = [];
      if (includeOptions) {
        // Con categorias elegidas, solo los suplementos de las personalizaciones que usan sus productos.
        const groupFilter: Record<string, unknown> = { comboOf: null };
        if (categoryIds) groupFilter._id = { $in: items.flatMap((i) => i.modifiers.map((m) => m.groupId)) };
        const groups = await ModifierGroup.find(groupFilter).sort({ name: 1 }).lean();
        options = groups.flatMap((g) =>
          g.options
            .filter((o) => o.priceDeltaCents > 0)
            .map((o) => ({
              groupId: g._id.toString(),
              optionId: o._id.toString(),
              name: optionLabel(g.name, o.name),
              currentCents: o.priceDeltaCents,
              newCents: raisePrice(o.priceDeltaCents, percent, roundTo),
            }))
        );
      }

      return {
        items: items.map((i) => ({
          menuItemId: i._id.toString(),
          name: i.name,
          categoryName: categoryName(i.categoryId),
          currentCents: i.priceCents,
          newCents: raisePrice(i.priceCents, percent, roundTo),
        })),
        options,
      };
    },
  },
  Mutation: {
    savePriceList: async (_: unknown, args: { input: PriceListInput }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const { input } = args;
      const name = input.name.trim();
      if (!name) throw new Error("La tarifa necesita un nombre");
      if (name.length > 60) throw new Error("El nombre es demasiado largo");
      const nameTaken = await PriceList.exists({
        status: { $ne: "CANCELADA" },
        name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, $options: "i" },
      });
      if (nameTaken) throw new Error(`Ya hay una tarifa "${name}"`);
      // "Aplicar ahora": con la hora del servidor, por si el reloj de la tablet va adelantado.
      const effectiveAt = input.applyNow ? new Date() : new Date(input.effectiveAt);
      if (Number.isNaN(effectiveAt.getTime())) throw new Error("Fecha no valida");
      if (effectiveAt.getTime() > Date.now() + MAX_DAYS_AHEAD * 86_400_000) throw new Error("La fecha esta demasiado lejos");

      const itemIds = input.items.map((i) => i.menuItemId);
      if (new Set(itemIds).size !== itemIds.length) throw new Error("Un producto esta repetido");
      const optionIds = input.options.map((o) => o.optionId);
      if (new Set(optionIds).size !== optionIds.length) throw new Error("Una opcion esta repetida");

      const items = await MenuItem.find({ _id: { $in: itemIds } }).select("name priceCents").lean();
      const listItems = input.items.map((entry) => {
        const item = items.find((i) => i._id.toString() === entry.menuItemId);
        if (!item) throw new Error("Producto no encontrado");
        validPrice(entry.priceCents, item.name);
        return { menuItemId: item._id, name: item.name, priceCents: entry.priceCents, previousCents: item.priceCents };
      });
      const groups = optionIds.length
        ? await ModifierGroup.find({ comboOf: null, "options._id": { $in: optionIds } }).select("name options").lean()
        : [];
      const listOptions = input.options.map((entry) => {
        const group = groups.find((g) => g.options.some((o) => o._id.toString() === entry.optionId));
        const option = group?.options.find((o) => o._id.toString() === entry.optionId);
        if (!group || !option) throw new Error("Opcion no encontrada");
        const label = optionLabel(group.name, option.name);
        validPrice(entry.priceDeltaCents, label);
        return {
          groupId: group._id,
          optionId: option._id,
          name: label,
          priceDeltaCents: entry.priceDeltaCents,
          previousCents: option.priceDeltaCents,
        };
      });
      const changed =
        listItems.some((i) => i.priceCents !== i.previousCents) || listOptions.some((o) => o.priceDeltaCents !== o.previousCents);
      if (!changed) throw new Error("La tarifa no cambia ningun precio");

      const list = await PriceList.create({
        name,
        status: "PROGRAMADA",
        effectiveAt,
        items: listItems,
        options: listOptions,
        createdByStaffId: staff.id,
      });
      // La propuesta ya es una tarifa: el borrador sobra.
      await PriceDraft.deleteMany({});
      if (effectiveAt.getTime() <= Date.now()) await applyDuePriceLists();
      return PriceList.findById(list._id).lean();
    },
    savePriceDraft: async (_: unknown, args: { input: PriceDraftInput }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const { input } = args;
      if (!Number.isFinite(input.percent) || input.percent < -50 || input.percent > 100) throw new Error("La subida tiene que estar entre -50 % y 100 %");
      if (!ROUNDINGS.includes(input.roundTo)) throw new Error("Redondeo no valido");
      const name = input.name.trim();
      if (name.length > 60) throw new Error("El nombre es demasiado largo");
      if (input.effectiveAt && !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input.effectiveAt)) throw new Error("Fecha no valida");
      const categoryIds = input.categoryIds ? [...new Set(input.categoryIds)] : null;
      if (categoryIds?.some((id) => !Types.ObjectId.isValid(id))) throw new Error("Categoria no valida");
      if (input.revertPriceListId && !Types.ObjectId.isValid(input.revertPriceListId)) throw new Error("Tarifa no valida");
      const data = {
        categoryIds: categoryIds?.map((id) => new Types.ObjectId(id)) ?? null,
        percent: input.percent,
        roundTo: input.roundTo,
        includeOptions: !!input.includeOptions,
        name,
        effectiveAt: input.effectiveAt,
        revertPriceListId: input.revertPriceListId ? new Types.ObjectId(input.revertPriceListId) : null,
        items: draftRows(input.items),
        options: draftRows(input.options),
        updatedByStaffId: staff.id,
      };
      // Uno como mucho: sustituye al que hubiera.
      const draft = await PriceDraft.findOneAndUpdate({}, data, { new: true, upsert: true, sort: { updatedAt: -1 } }).lean();
      await PriceDraft.deleteMany({ _id: { $ne: draft!._id } });
      return draft;
    },
    deletePriceDraft: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const result = await PriceDraft.deleteMany({});
      return result.deletedCount > 0;
    },
    saveOffer: async (_: unknown, args: { id?: string | null; input: OfferInput }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const data = await offerData(args.input);
      const offer = args.id
        ? await Offer.findByIdAndUpdate(args.id, data, { new: true }).lean()
        : (await Offer.create({ ...data, createdByStaffId: staff.id })).toObject();
      if (!offer) throw new Error("Oferta no encontrada");
      invalidateOffers();
      return offer;
    },
    deleteOffer: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const result = await Offer.findByIdAndDelete(args.id);
      invalidateOffers();
      return !!result;
    },
    cancelPriceList: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const list = await PriceList.findOneAndUpdate(
        { _id: args.id, status: "PROGRAMADA" },
        { $set: { status: "CANCELADA", cancelledAt: new Date() } },
        { new: true }
      ).lean();
      if (!list) throw new Error("Solo se puede cancelar una tarifa programada que aun no se ha aplicado");
      return list;
    },
  },
};
