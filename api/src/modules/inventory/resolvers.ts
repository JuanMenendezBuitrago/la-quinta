import { Types } from "mongoose";
import { EVENTS } from "../../config/pubsub";
import { withFilter } from "graphql-subscriptions";
import { GraphQLContext, requireStaff, wsSessionStillValid } from "../../graphql/context";
import { MenuCategory, MenuItem, ModifierGroup } from "../menu/model";
import { Order } from "../orders/model";
import { StaffUser } from "../users/model";
import {
  isDuplicateKeyError,
  OptionSupply,
  Preparation,
  PreparationDoc,
  Recipe,
  RecipeStepDoc,
  StockMovement,
  Supply,
  SupplyDoc,
  supplyNameKey,
  SupplyUnit,
} from "./model";
import { buildCostIndex, comboCost, CostModifier, productCost, ProductCostResult } from "./cost";
import { applyMovement, assertEnoughStock, MAX_QTY, positiveQty, roundQty } from "./stock";
import { Supplier } from "../suppliers/model";
import { removeImageIfUnused } from "../uploads/cleanup";

const ANY_STAFF = ["barra", "gestion"] as const;

interface SupplyInput {
  name: string;
  unit: SupplyUnit;
  category?: string | null;
  minStock: number;
  packPriceCents?: number | null;
  packQty?: number | null;
}

const MAX_PACK_PRICE = 100_000_000;

const MAX_STEPS = 30;
const MAX_STEP_LENGTH = 500;
const MAX_MINUTES = 24 * 60;
// Imagenes subidas por gestion (POST /uploads/), como las de la carta.
const STEP_IMAGE_PATTERN = /^\/uploads\/[\w.-]+$/;

/**
 * Pasos y tiempo estimado de una receta o elaboracion. Lo que no se envia (undefined) se queda
 * como estaba; el texto se recorta y los pasos sin texto ni foto se quitan; estimatedMinutes null
 * lo quita. Las fotos son rutas de POST /uploads.
 */
function howToPrepare(
  args: { steps?: { text: string; imageUrl?: string | null }[] | null; estimatedMinutes?: number | null },
  saved: { steps?: RecipeStepDoc[]; estimatedMinutes?: number | null } | null
) {
  const steps: RecipeStepDoc[] =
    args.steps === undefined || args.steps === null
      ? (saved?.steps ?? []).map((s) => ({ text: s.text, imageUrl: s.imageUrl ?? null }))
      : args.steps
          .map((s) => ({ text: s.text.trim(), imageUrl: s.imageUrl?.trim() || null }))
          .filter((s) => s.text || s.imageUrl);
  if (steps.length > MAX_STEPS) throw new Error(`Como mucho ${MAX_STEPS} pasos`);
  steps.forEach((s, i) => {
    if (s.text.length > MAX_STEP_LENGTH) throw new Error(`El paso ${i + 1} es demasiado largo (maximo ${MAX_STEP_LENGTH} caracteres)`);
    if (s.imageUrl && !STEP_IMAGE_PATTERN.test(s.imageUrl)) throw new Error(`La foto del paso ${i + 1} no es valida`);
  });

  let estimatedMinutes = args.estimatedMinutes === undefined ? saved?.estimatedMinutes ?? null : args.estimatedMinutes;
  if (estimatedMinutes != null) {
    if (!Number.isFinite(estimatedMinutes) || estimatedMinutes <= 0 || estimatedMinutes > MAX_MINUTES) {
      throw new Error("El tiempo estimado tiene que estar entre 0 y 24 horas");
    }
    estimatedMinutes = Math.round(estimatedMinutes * 2) / 2; // de medio en medio minuto
  }
  return { steps, estimatedMinutes };
}

/** Fotos de pasos que ya no estan tras guardar: se borran si nadie mas las usa. */
async function removeDroppedStepImages(before: RecipeStepDoc[] | undefined, after: RecipeStepDoc[]) {
  const kept = new Set(after.map((s) => s.imageUrl).filter(Boolean));
  for (const s of before ?? []) {
    if (s.imageUrl && !kept.has(s.imageUrl)) await removeImageIfUnused(s.imageUrl);
  }
}

function checkId(id: string, what: string) {
  if (!Types.ObjectId.isValid(id)) throw new Error(`${what} no encontrado`);
}

function cleanNote(note: string | null | undefined, required: boolean) {
  const value = note?.trim() ?? "";
  if (required && !value) throw new Error("Indica el motivo");
  if (value.length > 200) throw new Error("La nota no puede pasar de 200 caracteres");
  return value || undefined;
}

function cleanSupply(input: SupplyInput) {
  const name = input.name.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Indica el nombre del insumo");
  if (name.length > 60) throw new Error("El nombre no puede pasar de 60 caracteres");
  const category = input.category?.trim() ?? "";
  if (category.length > 40) throw new Error("La categoria no puede pasar de 40 caracteres");
  if (!Number.isFinite(input.minStock) || input.minStock < 0 || input.minStock > MAX_QTY) {
    throw new Error("El stock minimo no es valido");
  }
  return { name, nameKey: supplyNameKey(name), unit: input.unit, category, minStock: roundQty(input.minStock) };
}

/** Precio de referencia: undefined = no se toca; null = se quita; si no, los dos validados. */
function cleanPrice(input: SupplyInput): { packPriceCents: number; packQty: number } | null | undefined {
  if (input.packPriceCents === undefined && input.packQty === undefined) return undefined;
  if (input.packPriceCents == null && input.packQty == null) return null;
  if (input.packPriceCents == null || input.packQty == null) {
    throw new Error("Para el precio indica lo que cuesta el paquete y cuanto trae");
  }
  if (!Number.isInteger(input.packPriceCents) || input.packPriceCents <= 0 || input.packPriceCents > MAX_PACK_PRICE) {
    throw new Error("El precio del paquete no es valido");
  }
  if (!Number.isFinite(input.packQty) || input.packQty <= 0 || input.packQty > MAX_QTY) {
    throw new Error("La cantidad del paquete no es valida");
  }
  return { packPriceCents: input.packPriceCents, packQty: roundQty(input.packQty) };
}

/** Los precios y costes solo los ve Gestion. */
function gestionOnly<T>(ctx: GraphQLContext, value: T): T | null {
  return ctx.staff?.role === "gestion" ? value : null;
}

async function findSupply(id: string) {
  checkId(id, "Insumo");
  const supply = await Supply.findById(id).lean();
  if (!supply) throw new Error("Insumo no encontrado");
  return supply;
}

async function findActiveSupply(id: string) {
  const supply = await findSupply(id);
  if (!supply.active) throw new Error(`«${supply.name}» esta desactivado`);
  return supply;
}

function duplicateNameError(err: unknown): never {
  if (isDuplicateKeyError(err)) throw new Error("Ya existe un insumo con ese nombre");
  throw err;
}

/** Formato corto para notas del ledger: 1500 g -> "1,5 kg". */
function qtyText(qty: number, unit: SupplyUnit) {
  const fmt = (n: number) => n.toLocaleString("es-CO", { maximumFractionDigits: 2 });
  if (unit !== "ud" && Math.abs(qty) >= 1000) return `${fmt(qty / 1000)} ${unit === "g" ? "kg" : "L"}`;
  return `${fmt(qty)} ${unit}`;
}

/**
 * Si la elaboracion `supplyId` pasara a llevar `ingredientIds`, ¿alguno de ellos acaba usando
 * `supplyId` (directa o indirectamente)? Devuelve la cadena del ciclo para el mensaje de error.
 */
async function findCycle(supplyId: string, ingredientIds: string[]) {
  const all = await Preparation.find().select("supplyId lines.supplyId").lean();
  const uses = new Map(all.map((p) => [p.supplyId.toString(), p.lines.map((l) => l.supplyId.toString())]));
  uses.set(supplyId, ingredientIds);
  const visit = (id: string, path: string[]): string[] | null => {
    for (const next of uses.get(id) ?? []) {
      if (next === supplyId) return [...path, next];
      if (path.includes(next)) continue;
      const found = visit(next, [...path, next]);
      if (found) return found;
    }
    return null;
  };
  return visit(supplyId, [supplyId]);
}

const INITIAL_STOCK_NOTE = "Stock inicial";

/**
 * El conteo de stock inicial que apunta createSupply: con esa nota y del mismo momento en que se
 * creo el insumo (su _id lleva la fecha), para no confundirlo con un conteo a mano con esa nota.
 */
function isInitialStock(m: { reason: string; note?: string; createdAt: Date }, supplyId: Types.ObjectId) {
  const gap = new Date(m.createdAt).getTime() - supplyId.getTimestamp().getTime();
  return m.reason === "conteo" && m.note === INITIAL_STOCK_NOTE && gap >= -1000 && gap < 60_000;
}

export const inventoryResolvers = {
  Query: {
    supplies: async (_: unknown, args: { includeInactive?: boolean | null }, ctx: GraphQLContext) => {
      requireStaff(ctx, [...ANY_STAFF]);
      const filter = args.includeInactive ? {} : { active: true };
      return Supply.find(filter).collation({ locale: "es" }).sort({ category: 1, name: 1 }).lean();
    },

    supplyMovements: async (
      _: unknown,
      args: { supplyId: string; limit?: number | null; offset?: number | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, [...ANY_STAFF]);
      checkId(args.supplyId, "Insumo");
      const limit = Math.min(Math.max(args.limit ?? 30, 1), 100);
      const offset = Math.max(args.offset ?? 0, 0);
      const movements = await StockMovement.find({ supplyId: args.supplyId })
        .sort({ createdAt: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .lean();

      // Codigos de pedido y nombres del personal en dos consultas, no una por movimiento.
      const orderIds = movements.map((m) => m.orderId).filter((id): id is Types.ObjectId => !!id);
      const staffIds = movements.map((m) => m.staffId).filter((id): id is Types.ObjectId => !!id);
      const [orders, staff] = await Promise.all([
        orderIds.length ? Order.find({ _id: { $in: orderIds } }).select("code").lean() : [],
        staffIds.length ? StaffUser.find({ _id: { $in: staffIds } }).select("name").lean() : [],
      ]);
      const codeById = new Map(orders.map((o) => [o._id.toString(), o.code]));
      const nameById = new Map(staff.map((s) => [s._id.toString(), s.name]));

      return movements.map((m) => ({
        id: m._id.toString(),
        delta: m.delta,
        reason: m.reason,
        orderCode: m.orderId ? codeById.get(m.orderId.toString()) ?? null : null,
        staffName: m.staffId ? nameById.get(m.staffId.toString()) ?? null : null,
        note: m.note ?? null,
        countedQty: m.countedQty ?? null,
        createdAt: m.createdAt.toISOString(),
      }));
    },

    recipes: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, [...ANY_STAFF]);
      return Recipe.find().lean();
    },
    optionSupplies: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return OptionSupply.find().lean();
    },
    preparations: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, [...ANY_STAFF]);
      return Preparation.find().lean();
    },
    productCosts: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const [items, categories, recipes, supplies, preparations, groups, optionSupplies] = await Promise.all([
        MenuItem.find().select("name categoryId priceCents available onlyInCombos comboItems modifiers").lean(),
        MenuCategory.find().select("name order").lean(),
        Recipe.find().lean(),
        Supply.find().select("name packQty packPriceCents").lean(),
        Preparation.find().lean(),
        ModifierGroup.find({ comboOf: null }).select("name minSelect options._id options.name options.priceDeltaCents").lean(),
        OptionSupply.find().lean(),
      ]);
      const index = buildCostIndex(supplies, preparations);
      const recipeByItem = new Map(recipes.map((r) => [r.menuItemId.toString(), r]));
      const groupById = new Map(groups.map((g) => [g._id.toString(), g]));
      const supplyOfOption = new Map(optionSupplies.map((o) => [o.optionId.toString(), { supplyId: o.supplyId.toString(), qty: o.qty ?? null }]));
      // Con sus personalizaciones (las de los grupos a elegir de un combo no estan en groupById).
      const costed = new Map(
        items.map((item) => {
          const recipe = recipeByItem.get(item._id.toString());
          const modifiers: CostModifier[] = (item.modifiers ?? []).flatMap((m) => {
            const g = groupById.get(m.groupId.toString());
            if (!g) return [];
            return [{
              name: g.name,
              defaultOptionId: m.defaultOptionId?.toString() ?? null,
              minSelect: g.minSelect,
              options: g.options.map((o) => ({ id: o._id.toString(), name: o.name, priceDeltaCents: o.priceDeltaCents })),
            }];
          });
          const cost: ProductCostResult | null = recipe?.lines.length ? productCost(recipe.lines, modifiers, supplyOfOption, index) : null;
          return [item._id.toString(), { name: item.name, priceCents: item.priceCents, cost }];
        })
      );
      const categoryById = new Map(categories.map((c) => [c._id.toString(), c]));
      const round = (n: number) => Math.round(n * 100) / 100;

      return items
        .map((item) => {
          const category = categoryById.get(item.categoryId.toString());
          const base = {
            menuItemId: item._id.toString(),
            name: item.name,
            categoryId: item.categoryId.toString(),
            categoryName: category?.name ?? "",
            categoryOrder: category?.order ?? 0,
            priceCents: item.priceCents,
            available: item.available,
            onlyInCombos: !!item.onlyInCombos,
            isCombo: !!item.comboItems?.length,
          };
          if (item.comboItems?.length) {
            const combo = comboCost(item.comboItems, costed);
            const hasRecipe = item.comboItems.some((s) => s.menuItemIds.some((id) => costed.get(id.toString())?.cost));
            return {
              ...base,
              hasRecipe,
              costCents: hasRecipe ? round(combo.max) : null,
              costMinCents: hasRecipe ? round(combo.min) : null,
              recipeCents: null,
              takeawayExtraCents: round(combo.takeaway),
              separatePriceCents: combo.separate,
              missing: combo.missing,
            };
          }
          const cost = costed.get(item._id.toString())!.cost;
          return {
            ...base,
            hasRecipe: !!cost,
            costCents: cost ? round(cost.cents) : null,
            costMinCents: cost ? round(cost.minCents) : null,
            recipeCents: cost ? round(cost.recipeCents) : null,
            takeawayExtraCents: round(cost?.takeawayCents ?? 0),
            separatePriceCents: null,
            missing: cost?.missing ?? [],
          };
        })
        .sort((a, b) => a.categoryOrder - b.categoryOrder || a.name.localeCompare(b.name, "es"));
    },
  },

  Mutation: {
    createSupply: async (
      _: unknown,
      args: { input: SupplyInput; initialStock?: number | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const data = cleanSupply(args.input);
      const price = cleanPrice(args.input);
      const initial = args.initialStock ?? 0;
      if (!Number.isFinite(initial) || initial < 0 || initial > MAX_QTY) throw new Error("El stock inicial no es valido");

      const supply = await Supply.create({ ...data, ...(price ? { ...price, priceUpdatedAt: new Date() } : {}) }).catch(
        duplicateNameError
      );
      if (initial > 0) {
        return applyMovement({
          supplyId: supply._id,
          delta: initial,
          reason: "conteo",
          countedQty: roundQty(initial),
          staffId: staff.id,
          note: INITIAL_STOCK_NOTE,
        });
      }
      return supply.toObject();
    },

    updateSupply: async (_: unknown, args: { id: string; input: SupplyInput }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const current = await findSupply(args.id);
      const data = cleanSupply(args.input);
      const price = cleanPrice(args.input);
      // Cambiar g por ml con movimientos ya registrados dejaria el historial y las recetas sin sentido.
      if (data.unit !== current.unit && (await StockMovement.exists({ supplyId: current._id }))) {
        throw new Error("No se puede cambiar la unidad de un insumo con movimientos: crea uno nuevo");
      }
      // Lo que trae cada paquete de los proveedores esta en la unidad del insumo.
      if (data.unit !== current.unit && (await Supplier.exists({ "prices.supplyId": current._id }))) {
        throw new Error("No se puede cambiar la unidad de un insumo enlazado a un proveedor: quita antes el enlace");
      }
      const priceChanged =
        price !== undefined &&
        ((price?.packPriceCents ?? null) !== (current.packPriceCents ?? null) || (price?.packQty ?? null) !== (current.packQty ?? null));
      if (current.supplierPriceId && priceChanged) {
        throw new Error("Su precio sale del proveedor habitual: cámbialo en Proveedores");
      }
      const update: Record<string, unknown> = { $set: { ...data } };
      if (price === null) update.$unset = { packPriceCents: 1, packQty: 1, priceUpdatedAt: 1 };
      else if (price) {
        Object.assign(update.$set as object, price, priceChanged ? { priceUpdatedAt: new Date() } : {});
      }
      const supply = await Supply.findByIdAndUpdate(args.id, update, { new: true })
        .lean()
        .catch(duplicateNameError);
      if (!supply) throw new Error("Insumo no encontrado");
      return supply;
    },

    setSupplyActive: async (_: unknown, args: { id: string; active: boolean }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      await findSupply(args.id);
      if (!args.active) {
        const used = await Recipe.find({ "lines.supplyId": args.id }).select("menuItemId").lean();
        if (used.length) {
          const items = await MenuItem.find({ _id: { $in: used.map((r) => r.menuItemId) } }).select("name").lean();
          throw new Error(`Esta en las recetas de: ${items.map((i) => i.name).join(", ")}. Quitalo de ellas antes.`);
        }
        const preps = await Preparation.find({ "lines.supplyId": args.id }).select("supplyId").lean();
        if (preps.length) {
          const made = await Supply.find({ _id: { $in: preps.map((p) => p.supplyId) } }).select("name").lean();
          throw new Error(`Es ingrediente de: ${made.map((m) => m.name).join(", ")}. Quitalo de ellas antes.`);
        }
      }
      return Supply.findByIdAndUpdate(args.id, { $set: { active: args.active } }, { new: true }).lean();
    },

    deleteSupply: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const supply = await findSupply(args.id);
      // Con movimientos no se borra (se perderia el historial), salvo que el unico sea el stock
      // inicial que se apunto al crearlo: asi se puede borrar un insumo creado por error.
      const movements = await StockMovement.find({ supplyId: args.id }).select("reason note createdAt").limit(2).lean();
      const onlyInitial = movements.length === 1 && isInitialStock(movements[0], supply._id);
      if (movements.length && !onlyInitial) {
        throw new Error("Tiene movimientos registrados: desactivalo en lugar de borrarlo");
      }
      if (await Recipe.exists({ "lines.supplyId": args.id })) {
        throw new Error("Esta en alguna receta: quitalo de ella antes");
      }
      if (await Preparation.exists({ "lines.supplyId": args.id })) {
        throw new Error("Es ingrediente de alguna elaboracion: quitalo de ella antes");
      }
      if (await Preparation.exists({ supplyId: args.id })) {
        throw new Error("Es una elaboracion: quitale la receta antes");
      }
      if (await OptionSupply.exists({ supplyId: args.id })) {
        throw new Error("Es el insumo de una opcion de la carta: quitalo de ella antes");
      }
      if (onlyInitial) await StockMovement.deleteOne({ _id: movements[0]._id });
      await Supply.deleteOne({ _id: args.id });
      // Los precios de los proveedores se quedan, sin enlace.
      await Supplier.updateMany(
        { "prices.supplyId": supply._id },
        { $unset: { "prices.$[p].supplyId": 1, "prices.$[p].packQty": 1 } },
        { arrayFilters: [{ "p.supplyId": supply._id }] }
      );
      return true;
    },

    adjustStock: async (
      _: unknown,
      args: { supplyId: string; delta: number; note: string },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      const supply = await findSupply(args.supplyId);
      if (!Number.isFinite(args.delta) || roundQty(args.delta) === 0 || Math.abs(args.delta) > MAX_QTY) {
        throw new Error("El ajuste no es valido");
      }
      assertEnoughStock(supply, roundQty(args.delta));
      return applyMovement({
        supplyId: args.supplyId,
        delta: args.delta,
        reason: "ajuste",
        staffId: staff.id,
        note: cleanNote(args.note, true),
      });
    },

    setOptionSupply: async (
      _: unknown,
      args: { optionId: string; supplyId?: string | null; qty?: number | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      checkId(args.optionId, "Opcion");
      if (!(await ModifierGroup.exists({ "options._id": args.optionId }))) throw new Error("Opcion no encontrada");
      if (!args.supplyId) {
        await OptionSupply.deleteOne({ optionId: args.optionId });
        return null;
      }
      const supply = await findActiveSupply(args.supplyId);
      const qty = args.qty ? positiveQty(args.qty, `La cantidad de «${supply.name}»`) : null;
      return OptionSupply.findOneAndUpdate(
        { optionId: args.optionId },
        { $set: { supplyId: supply._id, qty } },
        { upsert: true, new: true }
      ).lean();
    },

    setRecipe: async (
      _: unknown,
      args: {
        menuItemId: string;
        lines: { supplyId: string; qty: number; onlyTakeaway: boolean }[];
        steps?: { text: string; imageUrl?: string | null }[] | null;
        estimatedMinutes?: number | null;
      },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      checkId(args.menuItemId, "Producto");
      if (!(await MenuItem.exists({ _id: args.menuItemId }))) throw new Error("Producto no encontrado");
      const saved = await Recipe.findOne({ menuItemId: args.menuItemId }).select("steps estimatedMinutes").lean();
      const how = howToPrepare(args, saved);

      // Sin ingredientes, la receta sigue si tiene pasos o tiempo (no descuenta nada).
      if (!args.lines.length && !how.steps.length && how.estimatedMinutes == null) {
        await Recipe.deleteOne({ menuItemId: args.menuItemId });
        await removeDroppedStepImages(saved?.steps, []);
        return null;
      }
      if (args.lines.length > 30) throw new Error("Demasiados ingredientes en la receta");

      const seen = new Set<string>();
      const lines = [];
      for (const line of args.lines) {
        const supply = await findActiveSupply(line.supplyId);
        const key = `${line.supplyId}:${line.onlyTakeaway}`;
        if (seen.has(key)) throw new Error(`«${supply.name}» esta repetido en la receta`);
        seen.add(key);
        lines.push({
          supplyId: supply._id,
          qty: positiveQty(line.qty, `La cantidad de «${supply.name}»`),
          onlyTakeaway: line.onlyTakeaway,
        });
      }

      const recipe = await Recipe.findOneAndUpdate(
        { menuItemId: args.menuItemId },
        { $set: { lines, ...how, updatedAt: new Date() } },
        { new: true, upsert: true }
      ).lean();
      await removeDroppedStepImages(saved?.steps, how.steps);
      return recipe;
    },

    setPreparation: async (
      _: unknown,
      args: {
        supplyId: string;
        yieldQty: number;
        lines: { supplyId: string; qty: number }[];
        steps?: { text: string; imageUrl?: string | null }[] | null;
        estimatedMinutes?: number | null;
      },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      const made = await findSupply(args.supplyId);
      const saved = await Preparation.findOne({ supplyId: made._id }).select("steps estimatedMinutes").lean();
      const how = howToPrepare(args, saved);
      if (!args.lines.length) {
        await Preparation.deleteOne({ supplyId: made._id });
        await removeDroppedStepImages(saved?.steps, []);
        return null;
      }
      if (!made.active) throw new Error(`«${made.name}» esta desactivado`);
      if (args.lines.length > 30) throw new Error("Demasiados ingredientes en la elaboracion");
      const yieldQty = positiveQty(args.yieldQty, "Lo que sale de una tanda");

      const seen = new Set<string>();
      const lines = [];
      for (const line of args.lines) {
        const supply = await findActiveSupply(line.supplyId);
        if (supply._id.equals(made._id)) throw new Error(`«${made.name}» no puede ser ingrediente de si misma`);
        if (seen.has(line.supplyId)) throw new Error(`«${supply.name}» esta repetido en la elaboracion`);
        seen.add(line.supplyId);
        lines.push({ supplyId: supply._id, qty: positiveQty(line.qty, `La cantidad de «${supply.name}»`) });
      }

      const cycle = await findCycle(made._id.toString(), [...seen]);
      if (cycle) {
        const names = await Supply.find({ _id: { $in: cycle } }).select("name").lean();
        const nameOf = new Map(names.map((n) => [n._id.toString(), n.name]));
        throw new Error(`Las elaboraciones quedarian en circulo: ${cycle.map((id) => nameOf.get(id)).join(" → ")}`);
      }

      const prep = await Preparation.findOneAndUpdate(
        { supplyId: made._id },
        { $set: { yieldQty, lines, ...how, updatedAt: new Date() } },
        { new: true, upsert: true }
      ).lean();
      await removeDroppedStepImages(saved?.steps, how.steps);
      return prep;
    },

    recordProduction: async (
      _: unknown,
      args: { supplyId: string; qty: number; note?: string | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      const made = await findActiveSupply(args.supplyId);
      const prep = await Preparation.findOne({ supplyId: made._id }).lean();
      if (!prep) throw new Error(`«${made.name}» no tiene receta de elaboracion`);
      const qty = positiveQty(args.qty);
      const note = cleanNote(args.note, false);
      const factor = qty / prep.yieldQty;

      // Primero salen los ingredientes y luego entra lo producido. Si falta algun ingrediente en
      // el stock, se descuenta lo que hubiera (como en el consumo automatico, ver applyMovement):
      // en la cocina ya se ha preparado, y el registro no puede negarse a reflejarlo.
      const result: SupplyDoc[] = [];
      const ingredientNote = [`Produccion de ${qtyText(qty, made.unit)} de ${made.name}`, note].filter(Boolean).join(" · ");
      for (const line of prep.lines) {
        const delta = roundQty(line.qty * factor);
        if (delta <= 0) continue;
        result.push(
          await applyMovement({
            supplyId: line.supplyId,
            delta: -delta,
            reason: "produccion",
            staffId: staff.id,
            note: ingredientNote,
          })
        );
      }
      result.unshift(
        await applyMovement({ supplyId: made._id, delta: qty, reason: "produccion", staffId: staff.id, note })
      );
      return result;
    },

    recordStockEntry: async (
      _: unknown,
      args: { supplyId: string; qty: number; note?: string | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      await findActiveSupply(args.supplyId);
      return applyMovement({
        supplyId: args.supplyId,
        delta: positiveQty(args.qty),
        reason: "compra",
        staffId: staff.id,
        note: cleanNote(args.note, false),
      });
    },

    recordWaste: async (
      _: unknown,
      args: { supplyId: string; qty: number; note: string },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      const supply = await findActiveSupply(args.supplyId);
      const qty = positiveQty(args.qty);
      assertEnoughStock(supply, -qty);
      return applyMovement({
        supplyId: args.supplyId,
        delta: -qty,
        reason: "merma",
        staffId: staff.id,
        note: cleanNote(args.note, true),
      });
    },

    recordStockCount: async (
      _: unknown,
      args: { counts: { supplyId: string; countedQty: number }[]; note?: string | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      if (!args.counts.length) throw new Error("No hay nada que contar");
      const note = cleanNote(args.note, false);

      // Se valida todo antes de registrar nada: un conteo a medias seria peor que ninguno.
      const ids = new Set<string>();
      for (const c of args.counts) {
        await findActiveSupply(c.supplyId);
        if (ids.has(c.supplyId)) throw new Error("Hay un insumo repetido en el conteo");
        ids.add(c.supplyId);
        if (!Number.isFinite(c.countedQty) || c.countedQty < 0 || c.countedQty > MAX_QTY) {
          throw new Error("Hay una cantidad contada que no es valida");
        }
      }

      const result: SupplyDoc[] = [];
      for (const c of args.counts) {
        const counted = roundQty(c.countedQty);
        // El teorico se lee justo antes: si entra un consumo entre medias, la diferencia es minima.
        const current = await findSupply(c.supplyId);
        const delta = roundQty(counted - current.stock);
        // Tambien se registra si cuadra: deja constancia de que se conto ese dia.
        result.push(
          await applyMovement({
            supplyId: c.supplyId,
            delta,
            reason: "conteo",
            countedQty: counted,
            staffId: staff.id,
            note,
          })
        );
      }
      return result;
    },
  },

  Subscription: {
    inventoryAlerts: {
      subscribe: withFilter(
        (_: unknown, __: unknown, ctx: GraphQLContext) => {
          requireStaff(ctx, [...ANY_STAFF]);
          return ctx.pubsub.asyncIterator(EVENTS.INVENTORY_LOW);
        },
        // Si la sesion dejo de valer (cuenta desactivada, contraseña cambiada), no le llega nada.
        (_payload, _variables, ctx: GraphQLContext) => wsSessionStillValid(ctx)
      ),
    },
  },

  Supply: {
    id: (doc: SupplyDoc) => doc._id.toString(),
    low: (doc: SupplyDoc) => doc.stock <= doc.minStock,
    packPriceCents: (doc: SupplyDoc, _: unknown, ctx: GraphQLContext) => gestionOnly(ctx, doc.packPriceCents ?? null),
    packQty: (doc: SupplyDoc, _: unknown, ctx: GraphQLContext) => gestionOnly(ctx, doc.packQty ?? null),
    priceUpdatedAt: (doc: SupplyDoc, _: unknown, ctx: GraphQLContext) => gestionOnly(ctx, doc.priceUpdatedAt?.toISOString() ?? null),
    supplierPriceId: (doc: SupplyDoc, _: unknown, ctx: GraphQLContext) => gestionOnly(ctx, doc.supplierPriceId?.toString() ?? null),
    unitCostCents: async (doc: SupplyDoc, _: unknown, ctx: GraphQLContext) => {
      if (ctx.staff?.role !== "gestion") return null;
      const own = doc.packQty && doc.packPriceCents != null ? doc.packPriceCents / doc.packQty : null;
      // Una elaboracion se costea con sus ingredientes (indice completo: es poco y solo en Gestion).
      const prep = await Preparation.findOne({ supplyId: doc._id }).lean();
      if (!prep) return own;
      const [supplies, preparations] = await Promise.all([
        Supply.find().select("name packQty packPriceCents").lean(),
        Preparation.find().lean(),
      ]);
      return buildCostIndex(supplies, preparations).get(doc._id.toString())?.cost ?? own;
    },
  },

  OptionSupply: {
    optionId: (doc: { optionId: Types.ObjectId }) => doc.optionId.toString(),
    supply: (doc: { supplyId: Types.ObjectId }) => Supply.findById(doc.supplyId).lean().exec(),
  },
  Preparation: {
    supply: (doc: PreparationDoc) => Supply.findById(doc.supplyId).lean().exec(),
    steps: (doc: PreparationDoc) => doc.steps ?? [],
    lines: async (doc: PreparationDoc) => {
      const supplies = await Supply.find({ _id: { $in: doc.lines.map((l) => l.supplyId) } }).lean();
      const byId = new Map(supplies.map((s) => [s._id.toString(), s]));
      return doc.lines
        .filter((l) => byId.has(l.supplyId.toString()))
        .map((l) => ({ supply: byId.get(l.supplyId.toString()), qty: l.qty }));
    },
  },
  Recipe: {
    menuItemId: (doc: { menuItemId: Types.ObjectId }) => doc.menuItemId.toString(),
    steps: (doc: { steps?: RecipeStepDoc[] }) => doc.steps ?? [],
    lines: async (doc: { lines: { supplyId: Types.ObjectId; qty: number; onlyTakeaway: boolean }[] }) => {
      const supplies = await Supply.find({ _id: { $in: doc.lines.map((l) => l.supplyId) } }).lean();
      const byId = new Map(supplies.map((s) => [s._id.toString(), s]));
      // Un insumo borrado no puede estar en una receta (deleteSupply lo impide); por si acaso, se omite.
      return doc.lines
        .filter((l) => byId.has(l.supplyId.toString()))
        .map((l) => ({ supply: byId.get(l.supplyId.toString()), qty: l.qty, onlyTakeaway: l.onlyTakeaway }));
    },
  },
};
