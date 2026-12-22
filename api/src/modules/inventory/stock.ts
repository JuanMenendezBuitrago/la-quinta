import { Types } from "mongoose";
import { EVENTS, pubsub } from "../../config/pubsub";
import { StockMovement, StockReason, Supply, SupplyDoc } from "./model";

export interface MovementData {
  supplyId: Types.ObjectId | string;
  delta: number;
  reason: StockReason;
  orderId?: Types.ObjectId | string;
  staffId?: string;
  note?: string;
  countedQty?: number;
}

/** Redondeo a 2 decimales: evita saldos como 999.9999999 tras sumar gramos decimales. */
export function roundQty(value: number) {
  return Math.round(value * 100) / 100;
}

export const MAX_QTY = 1_000_000; // 1 t o 1000 L: por encima, seguro que es un error de tecleo

/** Cantidad de una entrada o merma: mayor que 0 y razonable, redondeada. */
export function positiveQty(qty: number, label = "La cantidad") {
  if (!Number.isFinite(qty) || qty <= 0) throw new Error(`${label} debe ser mayor que 0`);
  if (qty > MAX_QTY) throw new Error(`${label} es demasiado grande`);
  return roundQty(qty);
}

/**
 * Registra un movimiento en el ledger y actualiza el saldo cacheado del insumo.
 * El movimiento se crea primero: si falla (p. ej. consumo ya descontado para ese pedido),
 * el saldo no se toca. Si el proceso muriera entre los dos pasos, recalc-stock lo corrige.
 *
 * El stock nunca baja de 0: una salida mayor que lo que hay (p. ej. un consumo de un insumo cuya
 * entrada no se registro) solo descuenta lo que quedaba, y el movimiento guarda lo que de verdad
 * se desconto (con una nota de lo que faltaba). Asi la suma del ledger sigue siendo el saldo.
 * Las mermas y ajustes manuales se rechazan antes (ver assertEnoughStock).
 */
export async function applyMovement(data: MovementData): Promise<SupplyDoc> {
  const delta = roundQty(data.delta);
  const movement = await StockMovement.create({ ...data, delta });
  // Atomico. Salida: no baja de 0 (y si ya estuviera por debajo, no baja mas). Entrada: suma tal cual.
  // updatePipeline: mongoose 9 rechaza las actualizaciones con pipeline (array) si no se piden asi.
  let before: SupplyDoc | null;
  try {
    before = await Supply.findOneAndUpdate(
      { _id: data.supplyId },
      delta < 0
        ? [{ $set: { stock: { $round: [{ $max: [{ $min: ["$stock", 0] }, { $add: ["$stock", delta] }] }, 2] } } }]
        : { $inc: { stock: delta } },
      { new: false, updatePipeline: true }
    ).lean<SupplyDoc>();
  } catch (err) {
    // Sin saldo actualizado, el movimiento no debe quedar en el ledger (descuadraria el stock).
    await StockMovement.deleteOne({ _id: movement._id });
    throw err;
  }
  if (!before) {
    await StockMovement.deleteOne({ _id: movement._id });
    throw new Error("Insumo no encontrado");
  }
  const after = delta < 0 ? roundQty(Math.max(Math.min(before.stock, 0), before.stock + delta)) : roundQty(before.stock + delta);
  const applied = roundQty(after - before.stock);
  if (applied !== delta) {
    const missing = roundQty(applied - delta);
    const note = [data.note, `Faltaban ${missing} ${before.unit}: el stock no baja de 0`].filter(Boolean).join(" · ");
    await StockMovement.updateOne({ _id: movement._id }, { $set: { delta: applied, note: note.slice(0, 200) } });
  }
  const supply = { ...before, stock: after };

  // Aviso solo al cruzar el minimo (no en cada movimiento mientras siga bajo minimo).
  if (supply.active && before.stock > supply.minStock && supply.stock <= supply.minStock) {
    await pubsub.publish(EVENTS.INVENTORY_LOW, {
      inventoryAlerts: {
        supplyId: supply._id.toString(),
        name: supply.name,
        stock: supply.stock,
        minStock: supply.minStock,
        unit: supply.unit,
      },
    });
  }
  return supply;
}

/** Mermas y ajustes manuales: no pueden quitar mas de lo que hay (el stock no baja de 0). */
export function assertEnoughStock(supply: SupplyDoc, delta: number) {
  if (delta < 0 && roundQty(supply.stock + delta) < 0) {
    throw new Error(`De «${supply.name}» solo quedan ${roundQty(Math.max(supply.stock, 0))} ${supply.unit}: no se puede quitar mas`);
  }
}

/**
 * Pone a 0 los insumos con stock negativo (de antes de que el stock no pudiera bajar de 0), con
 * un ajuste en su ledger. Idempotente: se ejecuta al arrancar y solo toca los que esten en negativo.
 */
export async function fixNegativeStock() {
  const negatives = await Supply.find({ stock: { $lt: 0 } }).select("name stock").lean();
  for (const s of negatives) {
    const delta = roundQty(-s.stock);
    await StockMovement.create({ supplyId: s._id, delta, reason: "ajuste", note: "Correccion: el stock no puede ser negativo (a 0)" });
    await Supply.updateOne({ _id: s._id }, { $inc: { stock: delta } });
  }
  // eslint-disable-next-line no-console
  if (negatives.length) console.log(`[inventario] ${negatives.length} insumo(s) con stock negativo puestos a 0`);
}

/**
 * Deshace el consumo automatico de un pedido: borra sus movimientos de "consumo" y devuelve esas
 * cantidades al saldo de cada insumo. Para un pedido que se elimina o que se modifica despues de
 * entregarlo (luego se vuelve a descontar con sus productos nuevos).
 */
export async function revertConsumption(orderId: Types.ObjectId | string) {
  const movements = await StockMovement.find({ orderId, reason: "consumo" }).select("supplyId delta").lean();
  const bySupply = new Map<string, number>();
  for (const m of movements) bySupply.set(m.supplyId.toString(), (bySupply.get(m.supplyId.toString()) ?? 0) + m.delta);
  await StockMovement.deleteMany({ orderId, reason: "consumo" });
  for (const [supplyId, total] of bySupply) {
    await Supply.updateOne({ _id: supplyId }, { $inc: { stock: -roundQty(total) } });
  }
}
