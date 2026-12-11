import { MenuItem, ModifierGroup } from "../menu/model";
import { PriceList, PriceListDoc } from "./model";
import { currentSnapshot, optionLabel, PriceChangeInput, recordPriceChanges } from "./history";

const CHECK_INTERVAL_MS = 60_000;

/**
 * Aplica una tarifa programada: pone sus precios en la carta, apunta cada cambio y la marca como
 * aplicada con la foto completa de la carta. Se puede repetir sin efecto (si se corta a medias, la
 * siguiente vuelta termina): solo escribe y apunta lo que aun no tiene el precio de la tarifa.
 */
export async function applyPriceList(list: PriceListDoc, now = new Date()) {
  const changes: PriceChangeInput[] = [];

  const items = await MenuItem.find({ _id: { $in: list.items.map((i) => i.menuItemId) } }).select("name priceCents");
  for (const entry of list.items) {
    const item = items.find((i) => i._id.equals(entry.menuItemId));
    if (!item || item.priceCents === entry.priceCents) continue;
    changes.push({ menuItemId: item._id, name: item.name, fromCents: item.priceCents, toCents: entry.priceCents });
    item.priceCents = entry.priceCents;
    await item.save();
  }

  const groupIds = [...new Set(list.options.map((o) => o.groupId.toString()))];
  const groups = await ModifierGroup.find({ _id: { $in: groupIds } });
  for (const group of groups) {
    let dirty = false;
    for (const option of group.options) {
      const entry = list.options.find((o) => o.optionId.equals(option._id));
      if (!entry || option.priceDeltaCents === entry.priceDeltaCents) continue;
      changes.push({
        groupId: group._id,
        optionId: option._id,
        name: optionLabel(group.name, option.name),
        fromCents: option.priceDeltaCents,
        toCents: entry.priceDeltaCents,
      });
      option.priceDeltaCents = entry.priceDeltaCents;
      dirty = true;
    }
    if (dirty) await group.save();
  }

  await recordPriceChanges(changes, {
    source: "tarifa",
    priceListId: list._id,
    staffId: list.createdByStaffId ?? null,
    at: now,
  });
  const snapshot = await currentSnapshot();
  await PriceList.updateOne({ _id: list._id, status: "PROGRAMADA" }, { $set: { status: "APLICADA", appliedAt: now, ...snapshot } });
  console.log(`[precios] tarifa "${list.name}" aplicada: ${changes.length} precios cambiados`);
  return changes.length;
}

let running: Promise<number> = Promise.resolve(0);

/**
 * Aplica, por orden de fecha, las tarifas programadas cuya hora ya llego. Las vueltas van en fila
 * (el temporizador y una tarifa guardada "para ya" no se pisan).
 */
export function applyDuePriceLists(now?: Date) {
  running = running
    .catch(() => 0)
    .then(async () => {
      const at = now ?? new Date();
      const due = await PriceList.find({ status: "PROGRAMADA", effectiveAt: { $lte: at } }).sort({ effectiveAt: 1 }).lean();
      for (const list of due) await applyPriceList(list, at);
      return due.length;
    });
  return running;
}

/** Al arrancar: aplica lo pendiente y vuelve a mirar cada minuto. */
export function startPriceListScheduler() {
  const run = () => applyDuePriceLists().catch((err) => console.error("[precios] error aplicando tarifas", err));
  void run();
  setInterval(run, CHECK_INTERVAL_MS).unref();
}
