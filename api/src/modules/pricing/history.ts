import { Types } from "mongoose";
import { MenuItem, ModifierGroup } from "../menu/model";
import { PriceChange, PriceList, PriceListItemDoc, PriceListOptionDoc } from "./model";

export interface PriceChangeInput {
  menuItemId?: Types.ObjectId | string | null;
  groupId?: Types.ObjectId | string | null;
  optionId?: Types.ObjectId | string | null;
  name: string;
  fromCents: number | null;
  toCents: number;
}

interface ChangeMeta {
  staffId?: string | Types.ObjectId | null;
  source: "carta" | "tarifa";
  priceListId?: Types.ObjectId | null;
  at?: Date;
}

const oid = (id: Types.ObjectId | string) => (typeof id === "string" ? new Types.ObjectId(id) : id);

/** Nombre con el que sale una opcion en el historial y en las tarifas: "Leche: Avena". */
export const optionLabel = (groupName: string, optionName: string) => `${groupName}: ${optionName}`;

/** Foto de los precios actuales de la carta: productos y suplementos (sin los grupos de combo). */
export async function currentSnapshot(): Promise<{ items: PriceListItemDoc[]; options: PriceListOptionDoc[] }> {
  const [items, groups] = await Promise.all([
    MenuItem.find().select("name priceCents").lean(),
    ModifierGroup.find({ comboOf: null }).select("name options").lean(),
  ]);
  return {
    items: items.map((i) => ({ menuItemId: i._id, name: i.name, priceCents: i.priceCents })),
    options: groups.flatMap((g) =>
      g.options.map((o) => ({
        groupId: g._id,
        optionId: o._id,
        name: optionLabel(g.name, o.name),
        priceDeltaCents: o.priceDeltaCents,
      }))
    ),
  };
}

/** Tarifa vigente: la ultima aplicada. */
export function currentPriceList() {
  return PriceList.findOne({ status: "APLICADA" }).sort({ effectiveAt: -1, appliedAt: -1 });
}

/**
 * Guarda los cambios de precio (los que de verdad cambian). Los hechos a mano en "Carta" tambien
 * ponen al dia la foto de la tarifa vigente.
 */
export async function recordPriceChanges(changes: PriceChangeInput[], meta: ChangeMeta) {
  const real = changes.filter((c) => c.fromCents !== c.toCents);
  if (!real.length) return;
  const at = meta.at ?? new Date();
  await PriceChange.insertMany(
    real.map((c) => ({
      menuItemId: c.menuItemId ? oid(c.menuItemId) : null,
      groupId: c.groupId ? oid(c.groupId) : null,
      optionId: c.optionId ? oid(c.optionId) : null,
      name: c.name,
      fromCents: c.fromCents,
      toCents: c.toCents,
      at,
      staffId: meta.staffId ? oid(meta.staffId) : null,
      source: meta.source,
      priceListId: meta.priceListId ?? null,
    }))
  );
  if (meta.source !== "carta") return;
  const list = await currentPriceList().select("_id").lean();
  if (!list) return;
  for (const c of real) {
    if (c.menuItemId) {
      const id = oid(c.menuItemId);
      const set = await PriceList.updateOne(
        { _id: list._id, "items.menuItemId": id },
        { $set: { "items.$.priceCents": c.toCents, "items.$.name": c.name } }
      );
      if (!set.matchedCount) {
        await PriceList.updateOne({ _id: list._id }, { $push: { items: { menuItemId: id, name: c.name, priceCents: c.toCents } } });
      }
    } else if (c.optionId && c.groupId) {
      const id = oid(c.optionId);
      const set = await PriceList.updateOne(
        { _id: list._id, "options.optionId": id },
        { $set: { "options.$.priceDeltaCents": c.toCents, "options.$.name": c.name } }
      );
      if (!set.matchedCount) {
        await PriceList.updateOne(
          { _id: list._id },
          { $push: { options: { groupId: oid(c.groupId), optionId: id, name: c.name, priceDeltaCents: c.toCents } } }
        );
      }
    }
  }
}

/** Cambios de suplemento al guardar un grupo de personalizaciones (opciones nuevas incluidas). */
export function optionChanges(
  groupId: Types.ObjectId,
  groupName: string,
  before: { _id: Types.ObjectId; priceDeltaCents: number }[],
  after: { _id: Types.ObjectId; name: string; priceDeltaCents: number }[]
): PriceChangeInput[] {
  const prev = new Map(before.map((o) => [o._id.toString(), o.priceDeltaCents]));
  return after
    .map((o) => ({
      groupId,
      optionId: o._id,
      name: optionLabel(groupName, o.name),
      fromCents: prev.get(o._id.toString()) ?? null,
      toCents: o.priceDeltaCents,
    }))
    // Una opcion nueva sin suplemento no es un precio que seguir.
    .filter((c) => !(c.fromCents === null && c.toCents === 0));
}

/**
 * Primera tarifa: si no hay ninguna, "Precios <año>" con los precios de hoy, ya aplicada. Asi el
 * historial empieza en algun sitio y las ofertas pueden volver a estos precios.
 */
export async function ensureInitialPriceList() {
  if (await PriceList.exists({})) return;
  const now = new Date();
  const snapshot = await currentSnapshot();
  await PriceList.create({
    name: `Precios ${now.getFullYear()}`,
    status: "APLICADA",
    effectiveAt: now,
    appliedAt: now,
    ...snapshot,
  });
  console.log(`[precios] tarifa inicial "Precios ${now.getFullYear()}" con ${snapshot.items.length} productos`);
}
