import { MenuItem, MenuItemDoc, ModifierGroup, ModifierGroupDoc } from "../menu/model";
import { comboComponents, EffectiveModifier, effectiveModifiers } from "../menu/combo";
import { bestOffer } from "../pricing/effective";
import { generateOrderCode, isDuplicateCodeError, Order, OrderDoc, OrderLineDoc, OrderLineOptionDoc, OrderStatus, OrderStatusChangeDoc } from "./model";

const MAX_CODE_ATTEMPTS = 5;
// Estados por los que pasa un pedido hasta entregarse, en orden.
const FLOW: OrderStatus[] = ["NUEVO", "EN_PREPARACION", "LISTO", "ENTREGADO"];
const MAX_QUANTITY = 99;

export interface OrderLineRequest {
  menuItemId: string;
  quantity: number;
  optionIds?: string[] | null;
}

/**
 * Personalizaciones de una linea: en cada grupo del producto, las opciones pedidas o, si no se
 * pidio ninguna, la de por defecto. Comprueba los limites del grupo, que las opciones esten
 * disponibles y que no se cuele ninguna que no sea de este producto. En un combo, `modifiers`
 * incluye las de sus partes (effectiveModifiers): las de una parte a elegir solo cuentan si se
 * eligio esa parte (sus grupos a elegir van primero, asi que ya estan resueltos).
 */
function resolveOptions(
  item: MenuItemDoc,
  modifiers: EffectiveModifier[],
  groups: ModifierGroupDoc[],
  optionIds: string[]
): OrderLineOptionDoc[] {
  const pending = new Set(optionIds);
  if (pending.size !== optionIds.length) throw new Error(`Hay una opcion repetida en "${item.name}"`);

  const chosen: OrderLineOptionDoc[] = [];
  for (const modifier of modifiers) {
    const group = groups.find((g) => g._id.equals(modifier.groupId));
    if (!group) continue; // grupo borrado: el producto ya no lo ofrece
    const showIf = modifier.showIfOptionIds ?? [];
    if (showIf.length && !chosen.some((c) => showIf.some((id) => id.equals(c.optionId)))) continue;
    const forWhat = modifier.comboPartName ? `"${modifier.comboPartName}" (del combo "${item.name}")` : `"${item.name}"`;
    let options = group.options.filter((o) => pending.has(o._id.toString()));
    options.forEach((o) => pending.delete(o._id.toString()));
    if (!options.length && modifier.defaultOptionId) {
      options = group.options.filter((o) => o._id.equals(modifier.defaultOptionId!));
    }
    for (const option of options) {
      if (!option.available) throw new Error(`"${option.name}" no esta disponible ahora: elige otra opcion de ${group.name.toLowerCase()} para ${forWhat}`);
    }
    if (options.length < group.minSelect) throw new Error(`Elige ${group.name.toLowerCase()} para ${forWhat}`);
    if (options.length > group.maxSelect) throw new Error(`Demasiadas opciones de ${group.name.toLowerCase()} en ${forWhat}`);
    for (const option of options) {
      chosen.push({
        groupId: group._id,
        groupName: modifier.comboPartName ? `${group.name} (${modifier.comboPartName})` : group.name,
        optionId: option._id,
        name: option.name,
        priceDeltaCents: option.priceDeltaCents,
        isDefault: !!modifier.defaultOptionId && option._id.equals(modifier.defaultOptionId),
        defaultOptionId: modifier.defaultOptionId ?? null,
        ...(modifier.comboPartIds?.length ? { comboPartIds: modifier.comboPartIds } : {}),
      });
    }
  }
  if (pending.size) throw new Error(`Opcion no valida para "${item.name}"`);
  return chosen;
}

/**
 * Lineas del pedido a partir de lo que pide el cliente o el personal: comprueba que cada producto
 * existe y esta disponible, y guarda su nombre, sus opciones y su precio de ese momento (si la
 * carta cambia despues, el pedido no se altera). El precio por unidad incluye los suplementos.
 */
/** Producto + opciones de una linea, para reconocer la misma linea al modificar un pedido. */
function lineKey(menuItemId: string, optionIds: string[]) {
  return `${menuItemId}:${[...optionIds].sort().join(",")}`;
}

/**
 * `keep`: lineas que ya tenia el pedido (al modificarlo). Una linea pedida con el mismo producto y
 * las mismas opciones conserva su nombre, opciones y precio de entonces, aunque la carta haya
 * cambiado o el producto se haya agotado: modificar otra cosa no debe re-cobrar ni bloquear lo
 * que ya estaba pedido. Solo las lineas nuevas o cambiadas pasan por la carta actual.
 */
export async function buildOrderLines(items: OrderLineRequest[], keep: OrderLineDoc[] = []) {
  if (items.length === 0) throw new Error("El pedido no puede estar vacio");
  for (const line of items) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > MAX_QUANTITY) {
      throw new Error(`La cantidad debe estar entre 1 y ${MAX_QUANTITY}`);
    }
  }

  const kept = new Map(
    keep.map((l) => [lineKey(l.menuItemId.toString(), (l.options ?? []).map((o) => o.optionId.toString())), l])
  );
  const menuItems = await MenuItem.find({ _id: { $in: items.map((i) => i.menuItemId) } }).lean();
  // Con las personalizaciones de las partes de los combos.
  const modifiersById = new Map(
    await Promise.all(menuItems.map(async (m) => [m._id.toString(), await effectiveModifiers(m)] as const))
  );
  const groupIds = [...modifiersById.values()].flatMap((mods) => mods.map((x) => x.groupId));
  const groups = groupIds.length ? await ModifierGroup.find({ _id: { $in: groupIds } }).lean() : [];

  const now = new Date();
  const lines = await Promise.all(items.map(async (line) => {
    const same = kept.get(lineKey(line.menuItemId, line.optionIds ?? []));
    if (same) {
      return {
        menuItemId: same.menuItemId,
        name: same.name,
        priceCents: same.priceCents,
        ...(same.offerName ? { regularPriceCents: same.regularPriceCents, offerName: same.offerName } : {}),
        quantity: line.quantity,
        options: same.options ?? [],
        components: same.components?.length ? same.components : undefined,
      };
    }
    const item = menuItems.find((m) => m._id.toString() === line.menuItemId);
    if (!item) throw new Error(`Producto no encontrado: ${line.menuItemId}`);
    if (!item.available) throw new Error(`"${item.name}" no esta disponible ahora`);
    if (item.onlyInCombos) throw new Error(`"${item.name}" solo se vende dentro de un combo`);
    const options = resolveOptions(item, modifiersById.get(line.menuItemId) ?? [], groups, line.optionIds ?? []);
    // Oferta por franja en marcha: rebaja el precio base (los suplementos van a su precio). Se
    // guarda el precio normal y el nombre de la oferta para el ticket y las cuentas.
    const supplements = options.reduce((sum, o) => sum + o.priceDeltaCents, 0);
    const offer = await bestOffer(item, now);
    const priceCents = (offer?.priceCents ?? item.priceCents) + supplements;
    const components = await comboComponents(item, options.map((o) => o.optionId.toString()), groups);
    return {
      menuItemId: item._id,
      name: item.name,
      priceCents,
      ...(offer ? { regularPriceCents: item.priceCents + supplements, offerName: offer.name } : {}),
      quantity: line.quantity,
      options,
      components: components.length ? components : undefined,
    };
  }));
  const totalCents = lines.reduce((sum, l) => sum + l.priceCents * l.quantity, 0);
  return { lines, totalCents };
}

/**
 * Crea el pedido con un codigo corto unico. El indice unico de `code` es la garantia real:
 * si el codigo generado ya existe, se reintenta con otro.
 */
export async function createWithUniqueCode(data: Omit<Partial<OrderDoc>, "_id" | "code">) {
  for (let attempt = 1; ; attempt++) {
    try {
      // El historial empieza con la creacion (y quien lo tomo, si fue el personal). Si nace mas
      // adelante en el flujo (guardar y pagar: ya entregado), lleva todos los pasos hasta ese
      // estado, todos con el mismo instante.
      const createdAt = data.createdAt ?? new Date();
      const steps = FLOW.slice(0, FLOW.indexOf(data.status ?? "NUEVO") + 1);
      const statusHistory: OrderStatusChangeDoc[] = steps.map((status) => ({ status, at: createdAt, staffId: data.createdByStaffId }));
      return await Order.create({ ...data, createdAt, statusHistory, code: generateOrderCode() });
    } catch (err) {
      if (!isDuplicateCodeError(err) || attempt >= MAX_CODE_ATTEMPTS) throw err;
    }
  }
}
