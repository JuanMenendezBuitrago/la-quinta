import { Types } from "mongoose";
import { ComboSlotDoc, MenuItem, MenuItemDoc, ModifierGroup } from "./model";

/**
 * Combos de precio cerrado (p. ej. "Brunch: Tostadas + cafe a elegir"). Un combo es un producto
 * normal de la carta, con su precio, y una lista de huecos:
 * - fijo: un solo producto, que siempre va (las Tostadas);
 * - a elegir: varios productos, de los que se elige uno al pedir (Americano o Capuccino).
 * Cada hueco a elegir es por dentro un grupo de personalizacion obligatorio (comboOf), con una opcion
 * por producto (menuItemId). Asi "Tomar pedido", la cola, los tickets y la edicion de pedidos ya lo
 * saben mostrar y pedir. El combo crea y borra esos grupos al guardarse; no salen en la lista de
 * personalizaciones. Al entregar el pedido, el inventario descuenta la receta de cada producto
 * incluido (las lineas guardan cuales en `components`).
 */

const MAX_SLOTS = 6;
const MAX_CHOICES = 10;
const MAX_SLOT_QUANTITY = 10;
const DEFAULT_CHOICE_LABEL = "A elegir";

export interface ComboSlotInput {
  label?: string | null;
  quantity?: number | null;
  menuItemIds: string[];
}

interface CleanSlot {
  label?: string;
  quantity: number;
  products: { _id: Types.ObjectId; name: string }[];
}

/** Valida los huecos: productos que existen, sin repetir en el hueco, y que no sean combos ni el propio. */
export async function cleanComboSlots(slots: ComboSlotInput[], itemId?: string): Promise<CleanSlot[]> {
  if (slots.length > MAX_SLOTS) throw new Error(`Un combo admite como mucho ${MAX_SLOTS} productos o huecos`);
  const ids = [...new Set(slots.flatMap((s) => s.menuItemIds))];
  if (ids.some((id) => !Types.ObjectId.isValid(id))) throw new Error("Producto del combo no valido");
  const products = await MenuItem.find({ _id: { $in: ids } }).select("name comboItems").lean();
  return slots.map((slot) => {
    if (!slot.menuItemIds.length) throw new Error("Cada parte del combo necesita al menos un producto");
    if (slot.menuItemIds.length > MAX_CHOICES) throw new Error(`Como mucho ${MAX_CHOICES} productos para elegir en una parte del combo`);
    if (new Set(slot.menuItemIds).size !== slot.menuItemIds.length) throw new Error("Hay un producto repetido en una parte del combo");
    const quantity = slot.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_SLOT_QUANTITY) {
      throw new Error(`La cantidad de cada parte del combo tiene que estar entre 1 y ${MAX_SLOT_QUANTITY}`);
    }
    const slotProducts = slot.menuItemIds.map((id) => {
      if (id === itemId) throw new Error("Un combo no puede incluirse a si mismo");
      const product = products.find((p) => p._id.toString() === id);
      if (!product) throw new Error("Un producto del combo ya no existe en la carta");
      if (product.comboItems?.length) throw new Error(`"${product.name}" es un combo: un combo no puede llevar otro`);
      return { _id: product._id, name: product.name };
    });
    const label = slot.label?.trim().slice(0, 40) || undefined;
    return { label, quantity, products: slotProducts };
  });
}

/** Borra los grupos de los huecos a elegir de un combo (al cambiarlo o borrarlo). */
export async function deleteComboGroups(itemId: Types.ObjectId | string) {
  await ModifierGroup.deleteMany({ comboOf: itemId });
}

/**
 * Guarda los huecos del combo en el producto (ya guardado, con sus personalizaciones normales) y
 * rehace los grupos de los huecos a elegir, que van primero en sus personalizaciones. Sin `slots`
 * (no se tocaron) solo vuelve a poner delante los grupos que ya tenia. Lista vacia: deja de ser combo.
 */
export async function saveCombo(itemId: Types.ObjectId, slots: CleanSlot[] | undefined) {
  const item = await MenuItem.findById(itemId);
  if (!item) throw new Error("Producto no encontrado");
  const comboGroupIds = new Set((await ModifierGroup.find({ comboOf: itemId }).select("_id").lean()).map((g) => g._id.toString()));
  const normalModifiers = item.modifiers.filter((m) => !comboGroupIds.has(m.groupId.toString()));

  let comboItems: ComboSlotDoc[] = item.comboItems.map((s) => ({
    label: s.label,
    menuItemIds: s.menuItemIds,
    quantity: s.quantity,
    groupId: s.groupId ?? null,
  }));
  if (slots) {
    await deleteComboGroups(itemId);
    comboItems = [];
    for (const slot of slots) {
      let groupId: Types.ObjectId | null = null;
      if (slot.products.length > 1) {
        const group = await ModifierGroup.create({
          name: slot.label ?? DEFAULT_CHOICE_LABEL,
          minSelect: 1,
          maxSelect: 1,
          comboOf: itemId,
          options: slot.products.map((p) => ({ name: p.name, priceDeltaCents: 0, available: true, menuItemId: p._id })),
        });
        groupId = group._id;
      }
      comboItems.push({ label: slot.label, menuItemIds: slot.products.map((p) => p._id), quantity: slot.quantity, groupId });
    }
  }
  // Sin opcion por defecto: obliga a elegir al pedir (como una personalizacion agotada).
  const comboModifiers = comboItems.flatMap((s) => (s.groupId ? [{ groupId: s.groupId, defaultOptionId: null }] : []));
  item.set({ comboItems, modifiers: [...comboModifiers, ...normalModifiers] });
  await item.save();
  return item;
}

/**
 * Productos que lleva una linea de un combo: los fijos y, de cada hueco a elegir, el de la opcion
 * elegida. Comprueba que esten disponibles (si se agota uno, el combo no se puede servir).
 */
export async function comboComponents(
  item: Pick<MenuItemDoc, "name" | "comboItems">,
  chosenOptionIds: string[],
  groups: { _id: Types.ObjectId; options: { _id: Types.ObjectId; menuItemId?: Types.ObjectId | null }[] }[]
) {
  if (!item.comboItems?.length) return [];
  const picks = item.comboItems.map((slot) => {
    if (!slot.groupId) return { menuItemId: slot.menuItemIds[0], quantity: slot.quantity };
    const group = groups.find((g) => g._id.equals(slot.groupId!));
    const option = group?.options.find((o) => chosenOptionIds.includes(o._id.toString()));
    return option?.menuItemId ? { menuItemId: option.menuItemId, quantity: slot.quantity } : null;
  });
  const ids = picks.flatMap((p) => (p ? [p.menuItemId] : []));
  const products = await MenuItem.find({ _id: { $in: ids } }).select("name available").lean();
  return picks.flatMap((p) => {
    if (!p) return [];
    const product = products.find((x) => x._id.equals(p.menuItemId));
    if (!product) return []; // borrado de la carta: no hay receta que descontar
    if (!product.available) throw new Error(`"${product.name}" (del combo "${item.name}") no esta disponible ahora`);
    return [{ menuItemId: product._id, name: product.name, quantity: p.quantity }];
  });
}

/**
 * Personalizacion de un producto tal como se pide. En un combo, ademas de las suyas, las de cada
 * parte (la Leche del Cappuccino, la Mermelada de la tostada), calculadas al leer: si cambian las
 * del Cappuccino, el combo las recoge sin volver a guardarlo.
 * - comboPartIds / comboPartName: de que parte(s) viene (el inventario la aplica a su receta).
 * - showIfOptionIds: si viene de una parte a elegir, solo se pide si se eligio esa parte (vacio:
 *   siempre). Un mismo grupo en varias partes va una sola vez (el carrito identifica las opciones
 *   por grupo): con la union de las condiciones, o sin condicion si alguna parte es fija.
 */
export interface EffectiveModifier {
  groupId: Types.ObjectId;
  defaultOptionId?: Types.ObjectId | null;
  comboPartIds?: Types.ObjectId[];
  comboPartName?: string;
  showIfOptionIds?: Types.ObjectId[];
}

export async function effectiveModifiers(item: Pick<MenuItemDoc, "modifiers" | "comboItems">): Promise<EffectiveModifier[]> {
  const own: EffectiveModifier[] = (item.modifiers ?? []).map((m) => ({ groupId: m.groupId, defaultOptionId: m.defaultOptionId ?? null }));
  const slots = item.comboItems ?? [];
  if (!slots.length) return own;

  const partIds = slots.flatMap((s) => s.menuItemIds);
  const choiceGroupIds = slots.flatMap((s) => (s.groupId ? [s.groupId] : []));
  const [parts, choiceGroups] = await Promise.all([
    MenuItem.find({ _id: { $in: partIds } }).select("name modifiers").lean(),
    choiceGroupIds.length ? ModifierGroup.find({ _id: { $in: choiceGroupIds } }).select("options._id options.menuItemId").lean() : [],
  ]);

  const ownGroups = new Set(own.map((m) => m.groupId.toString()));
  const inherited = new Map<string, { entry: EffectiveModifier; names: string[]; always: boolean }>();
  for (const slot of slots) {
    const group = slot.groupId ? choiceGroups.find((g) => g._id.equals(slot.groupId!)) : null;
    for (const partId of slot.menuItemIds) {
      const part = parts.find((p) => p._id.equals(partId));
      if (!part) continue;
      const fixed = !slot.groupId;
      const conditions = fixed ? [] : (group?.options ?? []).filter((o) => o.menuItemId?.equals(partId)).map((o) => o._id);
      if (!fixed && !conditions.length) continue; // la opcion que lo elige ya no existe
      for (const m of part.modifiers ?? []) {
        const key = m.groupId.toString();
        if (ownGroups.has(key)) continue;
        const found = inherited.get(key);
        if (!found) {
          inherited.set(key, {
            entry: { groupId: m.groupId, defaultOptionId: m.defaultOptionId ?? null, comboPartIds: [part._id], showIfOptionIds: conditions },
            names: [part.name],
            always: fixed,
          });
          continue;
        }
        if (!found.entry.comboPartIds!.some((id) => id.equals(part._id))) found.entry.comboPartIds!.push(part._id);
        if (!found.names.includes(part.name)) found.names.push(part.name);
        found.always ||= fixed;
        for (const c of conditions) if (!found.entry.showIfOptionIds!.some((x) => x.equals(c))) found.entry.showIfOptionIds!.push(c);
      }
    }
  }
  return [
    ...own,
    ...[...inherited.values()].map(({ entry, names, always }) => ({
      ...entry,
      comboPartName: names.join(" / "),
      showIfOptionIds: always ? [] : entry.showIfOptionIds,
    })),
  ];
}
