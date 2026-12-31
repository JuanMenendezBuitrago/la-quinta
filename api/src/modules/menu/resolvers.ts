import { GraphQLContext, requireStaff } from "../../graphql/context";
import { Types } from "mongoose";
import { MAX_EXTRA_IMAGES, MenuCategory, MenuItem, ModifierGroup, ModifierGroupDoc } from "./model";
import { removeImageIfUnused } from "../uploads/cleanup";
import { removeTileFiles } from "../photos/tileVideo";
import { cleanComboSlots, ComboSlotInput, deleteComboGroups, effectiveModifiers, saveCombo } from "./combo";
import { optionChanges, recordPriceChanges } from "../pricing/history";

const MAX_PRICE_DELTA_CENTS = 1_000_000;

interface ModifierGroupInput {
  name: string;
  minSelect: number;
  maxSelect: number;
  options: { id?: string | null; name: string; priceDeltaCents: number; available?: boolean | null }[];
}

/** Valida y normaliza un grupo; conserva los ids de las opciones existentes que se editan. */
function modifierGroupData(input: ModifierGroupInput, existing?: ModifierGroupDoc | null) {
  const name = input.name.trim();
  if (!name) throw new Error("El grupo necesita un nombre");
  if (!input.options.length) throw new Error("El grupo necesita al menos una opcion");
  if (!Number.isInteger(input.minSelect) || !Number.isInteger(input.maxSelect) || input.minSelect < 0 || input.maxSelect < 1) {
    throw new Error("Limites de seleccion no validos");
  }
  if (input.minSelect > input.maxSelect) throw new Error("El minimo no puede ser mayor que el maximo");
  if (input.maxSelect > input.options.length) throw new Error("El maximo no puede superar el numero de opciones");

  const seenNames = new Set<string>();
  const options = input.options.map((o) => {
    const optionName = o.name.trim();
    if (!optionName) throw new Error("Todas las opciones necesitan un nombre");
    const key = optionName.toLowerCase();
    if (seenNames.has(key)) throw new Error(`La opcion "${optionName}" esta repetida`);
    seenNames.add(key);
    if (!Number.isInteger(o.priceDeltaCents) || o.priceDeltaCents < 0 || o.priceDeltaCents > MAX_PRICE_DELTA_CENTS) {
      throw new Error(`Suplemento no valido en "${optionName}"`);
    }
    if (o.id && !existing?.options.some((x) => x._id.toString() === o.id)) throw new Error("Opcion no encontrada");
    return {
      _id: o.id ? new Types.ObjectId(o.id) : new Types.ObjectId(),
      name: optionName,
      priceDeltaCents: o.priceDeltaCents,
      available: o.available ?? true,
    };
  });
  return { name, minSelect: input.minSelect, maxSelect: input.maxSelect, options };
}

/**
 * Personalizaciones de un producto: grupos existentes, sin repetir, y la opcion por defecto
 * (si la hay) tiene que ser de ese grupo. Un grupo obligatorio de una sola opcion necesita
 * defecto: si no, el "+" de la carta no sabria que servir.
 */
async function validateItemModifiers(modifiers: { groupId: string; defaultOptionId?: string | null }[]) {
  const ids = modifiers.map((m) => m.groupId);
  if (new Set(ids).size !== ids.length) throw new Error("Una personalizacion esta repetida en el producto");
  const groups = await ModifierGroup.find({ _id: { $in: ids } }).lean();
  return modifiers.map((m) => {
    const group = groups.find((g) => g._id.toString() === m.groupId);
    if (!group) throw new Error("Personalizacion no encontrada");
    if (m.defaultOptionId && !group.options.some((o) => o._id.toString() === m.defaultOptionId)) {
      throw new Error(`La opcion por defecto no pertenece a "${group.name}"`);
    }
    if (!m.defaultOptionId && group.minSelect >= 1 && group.maxSelect === 1) {
      throw new Error(`Elige la opcion por defecto de "${group.name}"`);
    }
    return { groupId: group._id, defaultOptionId: m.defaultOptionId ? new Types.ObjectId(m.defaultOptionId) : null };
  });
}

const MAX_PAIRINGS = 4;

/** «Va bien con»: productos que existen, sin repetir, sin el propio y como mucho MAX_PAIRINGS. */
async function cleanPairings(ids: string[], itemId?: string) {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_PAIRINGS) throw new Error(`Como mucho ${MAX_PAIRINGS} productos en «Va bien con»`);
  if (unique.some((id) => !Types.ObjectId.isValid(id))) throw new Error("Producto de «Va bien con» no valido");
  if (itemId && unique.includes(itemId)) throw new Error("Un producto no puede sugerirse a si mismo");
  const found = await MenuItem.countDocuments({ _id: { $in: unique } });
  if (found !== unique.length) throw new Error("Un producto de «Va bien con» ya no existe en la carta");
  return unique.map((id) => new Types.ObjectId(id));
}

/** Mas fotos: sin vacias, sin repetir, sin la principal y como mucho MAX_EXTRA_IMAGES. */
function cleanExtraImages(urls: string[], mainUrl: unknown) {
  const main = typeof mainUrl === "string" ? mainUrl.trim() : "";
  const unique = [...new Set(urls.map((u) => u.trim()).filter((u) => u && u !== main))];
  if (unique.length > MAX_EXTRA_IMAGES) throw new Error(`Como mucho ${MAX_EXTRA_IMAGES} fotos además de la principal`);
  return unique;
}

/** Todas las imagenes de un producto: la principal y las demas. */
function imagesOf(item: { imageUrl?: string | null; extraImageUrls?: string[] | null } | null | undefined) {
  return [item?.imageUrl, ...(item?.extraImageUrls ?? [])].filter((u): u is string => !!u);
}

async function menuItemData(input: any, itemId?: string) {
  // Omitido o null: no cambian.
  if (input.extraImageUrls === undefined || input.extraImageUrls === null) {
    const { extraImageUrls: _keep, ...rest } = input;
    input = rest;
  } else {
    input = { ...input, extraImageUrls: cleanExtraImages(input.extraImageUrls, input.imageUrl) };
  }
  if (input.pairingIds === undefined || input.pairingIds === null) {
    const { pairingIds: _keep, ...rest } = input;
    input = rest;
  } else {
    const { pairingIds, ...rest } = input;
    input = { ...rest, pairings: await cleanPairings(pairingIds, itemId) };
  }
  // Omitido o null: no cambia (no se borra el campo).
  if (input.onlyInCombos === undefined || input.onlyInCombos === null) {
    const { onlyInCombos: _keep, ...rest } = input;
    input = rest;
  }
  if (input.tileSize === undefined || input.tileSize === null) {
    const { tileSize: _keep, ...rest } = input;
    input = rest;
  }
  if (input.modifiers === undefined || input.modifiers === null) {
    const { modifiers: _omit, ...rest } = input;
    return rest;
  }
  return { ...input, modifiers: await validateItemModifiers(input.modifiers) };
}

const ONLY_IN_COMBOS_COMBO_ERROR = "Un combo no puede ser «solo en combos»: desmarca una de las dos";

/** Imagen nueva puesta por gestion en Carta: es una foto de verdad (las de IA se asignaron con apply-images.py). */
function realPhotoAfter(imageUrl: unknown) {
  return typeof imageUrl === "string" && !!imageUrl.trim();
}

export const menuResolvers = {
  Query: {
    menu: async () => {
      return MenuCategory.find().sort({ order: 1 }).exec();
    },
    // Tambien cuentan los ocultos: quitar un producto de la carta la cambia.
    menuUpdatedAt: async () => {
      const last = await MenuItem.findOne().sort({ updatedAt: -1 }).select("updatedAt").lean();
      return last?.updatedAt?.toISOString() ?? null;
    },
    // Sin los huecos a elegir de los combos: esos los gestiona su combo.
    modifierGroups: async () => ModifierGroup.find({ comboOf: null }).sort({ name: 1 }).exec(),
  },
  MenuCategory: {
    id: (doc: any) => doc._id.toString(),
    items: async (doc: any, args: { includeUnavailable?: boolean }, ctx: GraphQLContext) => {
      const filter: Record<string, unknown> = { categoryId: doc._id };
      if (args.includeUnavailable) {
        requireStaff(ctx, ["gestion", "barra"]);
      } else {
        filter.available = true;
        filter.onlyInCombos = { $ne: true };
      }
      // Los destacados, los primeros de su categoria; el resto, en el orden de siempre.
      // No se ordena por `featured` en la base de datos: los productos sin el campo irian detras de los
      // que lo tienen a false, y con solo editar uno saltaria al principio.
      const items = await MenuItem.find(filter).sort({ _id: 1 }).exec();
      return [...items.filter((i) => i.featured), ...items.filter((i) => !i.featured)];
    },
  },
  MenuItem: {
    id: (doc: any) => doc._id.toString(),
    category: (doc: any) => MenuCategory.findById(doc.categoryId),
    hasRealPhoto: (doc: any) => !!doc.imageUrl && !!doc.realPhoto,
    extraImageUrls: (doc: any) => doc.extraImageUrls ?? [],
    isCombo: (doc: any) => !!doc.comboItems?.length,
    onlyInCombos: (doc: any) => !!doc.onlyInCombos,
    featured: (doc: any) => !!doc.featured,
    tileSize: (doc: any) => doc.tileSize ?? "NORMAL",
    pairingIds: (doc: any) => (doc.pairings ?? []).map((id: Types.ObjectId) => id.toString()),
    comboItems: async (doc: any) => {
      const slots: { label?: string; quantity: number; menuItemIds: Types.ObjectId[] }[] = doc.comboItems ?? [];
      if (!slots.length) return [];
      const products = await MenuItem.find({ _id: { $in: slots.flatMap((s) => s.menuItemIds) } }).select("name").lean();
      return slots.map((s) => ({
        label: s.label ?? null,
        quantity: s.quantity,
        products: s.menuItemIds.flatMap((id) => {
          const p = products.find((x) => x._id.equals(id));
          return p ? [{ id: p._id.toString(), name: p.name }] : [];
        }),
      }));
    },
    // Grupos borrados despues de asignarlos no se muestran (deleteModifierGroup ya los quita).
    // En un combo, tambien las de sus partes (ver effectiveModifiers).
    modifiers: async (doc: any) => {
      const modifiers = await effectiveModifiers(doc);
      if (!modifiers.length) return [];
      const groups = await ModifierGroup.find({ _id: { $in: modifiers.map((m) => m.groupId) } }).exec();
      return modifiers.flatMap((m) => {
        const group = groups.find((g) => g._id.equals(m.groupId));
        return group
          ? [{
              group,
              defaultOptionId: m.defaultOptionId?.toString() ?? null,
              comboPartName: m.comboPartName ?? null,
              showIfOptionIds: (m.showIfOptionIds ?? []).map((id) => id.toString()),
            }]
          : [];
      });
    },
  },
  ModifierGroup: {
    id: (doc: any) => doc._id.toString(),
    isCombo: (doc: any) => !!doc.comboOf,
    options: (doc: any, args: { includeUnavailable?: boolean }, ctx: GraphQLContext) => {
      if (args.includeUnavailable) {
        requireStaff(ctx, ["gestion", "barra"]);
        return doc.options;
      }
      return doc.options.filter((o: any) => o.available);
    },
  },
  ModifierOption: {
    id: (doc: any) => doc._id.toString(),
  },
  Mutation: {
    createMenuCategory: async (
      _: unknown,
      args: { name: string; order?: number },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      return MenuCategory.create({ name: args.name, order: args.order ?? 0 });
    },
    updateMenuCategory: async (
      _: unknown,
      args: { id: string; name?: string; order?: number },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      const update: Record<string, unknown> = {};
      if (args.name !== undefined) update.name = args.name;
      if (args.order !== undefined) update.order = args.order;
      const category = await MenuCategory.findByIdAndUpdate(args.id, update, { new: true });
      if (!category) throw new Error("Categoria no encontrada");
      return category;
    },
    createMenuItem: async (_: unknown, args: { input: any }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const { comboItems, ...input } = args.input;
      const slots = comboItems ? await cleanComboSlots(comboItems as ComboSlotInput[]) : undefined;
      if (input.onlyInCombos && slots?.length) throw new Error(ONLY_IN_COMBOS_COMBO_ERROR);
      const data = await menuItemData(input);
      const item = await MenuItem.create({ ...data, realPhoto: realPhotoAfter(data.imageUrl) });
      await recordPriceChanges(
        [{ menuItemId: item._id, name: item.name, fromCents: null, toCents: item.priceCents }],
        { source: "carta", staffId: staff.id }
      );
      return slots?.length ? saveCombo(item._id, slots) : item;
    },
    updateMenuItem: async (
      _: unknown,
      args: { id: string; input: any },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["gestion"]);
      // Los huecos del combo se guardan aparte (saveCombo rehace sus grupos); omitidos, no cambian.
      const { comboItems, ...input } = args.input;
      const slots = comboItems ? await cleanComboSlots(comboItems as ComboSlotInput[], args.id) : undefined;
      if (input.onlyInCombos) {
        const current = slots ?? (await MenuItem.findById(args.id).select("comboItems").lean())?.comboItems ?? [];
        if (current.length) throw new Error(ONLY_IN_COMBOS_COMBO_ERROR);
      }
      const previous = await MenuItem.findByIdAndUpdate(args.id, await menuItemData(input, args.id)).select("imageUrl extraImageUrls priceCents").lean();
      if (!previous) throw new Error("Producto no encontrado");
      const item = await saveCombo(previous._id, slots);
      await recordPriceChanges(
        [{ menuItemId: item._id, name: item.name, fromCents: previous.priceCents, toCents: item.priceCents }],
        { source: "carta", staffId: staff.id }
      );
      // Imagen principal cambiada: la nueva es real; la misma conserva lo que fuera (IA o real).
      if (previous.imageUrl !== item.imageUrl) {
        item.realPhoto = realPhotoAfter(item.imageUrl);
        await item.save();
      }
      // Imagenes reemplazadas o quitadas (la principal o las demas): fuera el archivo si ya no lo usa
      // nadie. Una que pasa de las demas a principal (o al reves) sigue en el producto.
      const kept = new Set(imagesOf(item));
      for (const url of imagesOf(previous)) {
        if (!kept.has(url)) await removeImageIfUnused(url);
      }
      return item;
    },
    deleteMenuItem: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const result = await MenuItem.findByIdAndDelete(args.id);
      for (const url of imagesOf(result)) await removeImageIfUnused(url);
      await removeTileFiles(result?.tileVideo);
      if (result) {
        await deleteComboGroups(result._id);
        // Que no quede sugerido en el «Va bien con» de otros productos.
        await MenuItem.updateMany({ pairings: result._id }, { $pull: { pairings: result._id } });
      }
      return !!result;
    },
    setMenuItemAvailability: async (
      _: unknown,
      args: { id: string; available: boolean },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["barra", "gestion"]);
      const item = await MenuItem.findByIdAndUpdate(
        args.id,
        { available: args.available },
        { new: true }
      );
      if (!item) throw new Error("Producto no encontrado");
      return item;
    },
    setMenuItemFeatured: async (_: unknown, args: { id: string; featured: boolean }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const item = await MenuItem.findByIdAndUpdate(args.id, { featured: args.featured }, { new: true });
      if (!item) throw new Error("Producto no encontrado");
      return item;
    },
    createModifierGroup: async (_: unknown, args: { input: ModifierGroupInput }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const group = await ModifierGroup.create(modifierGroupData(args.input));
      await recordPriceChanges(optionChanges(group._id, group.name, [], group.options), { source: "carta", staffId: staff.id });
      return group;
    },
    updateModifierGroup: async (_: unknown, args: { id: string; input: ModifierGroupInput }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const existing = await ModifierGroup.findById(args.id).lean();
      if (!existing || existing.comboOf) throw new Error("Personalizacion no encontrada");
      const data = modifierGroupData(args.input, existing);
      const updated = await ModifierGroup.findByIdAndUpdate(args.id, data, { new: true });
      await recordPriceChanges(optionChanges(existing._id, data.name, existing.options, data.options), {
        source: "carta",
        staffId: staff.id,
      });
      // Una opcion eliminada que era la de por defecto de algun producto deja ese producto sin
      // defecto. Si el grupo es obligatorio, la carta pide elegirla al pedir y al editar el producto.
      const kept = new Set(data.options.map((o) => o._id.toString()));
      const removed = existing.options.filter((o) => !kept.has(o._id.toString())).map((o) => o._id);
      if (removed.length) {
        await MenuItem.updateMany(
          { modifiers: { $elemMatch: { groupId: existing._id, defaultOptionId: { $in: removed } } } },
          { $set: { "modifiers.$[m].defaultOptionId": null } },
          { arrayFilters: [{ "m.groupId": existing._id, "m.defaultOptionId": { $in: removed } }] }
        );
      }
      return updated;
    },
    deleteModifierGroup: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const result = await ModifierGroup.findOneAndDelete({ _id: args.id, comboOf: null });
      if (!result) return false;
      await MenuItem.updateMany({}, { $pull: { modifiers: { groupId: result._id } } });
      return true;
    },
  },
};
