import { Schema, model, Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { StaffUser } from "../users/model";
import { isDuplicateKeyError, Supply, supplyNameKey } from "./model";
import { applyMovement, positiveQty } from "./stock";

/**
 * Lista de la compra: lo que el personal apunta que hay que comprar, con su urgencia. Va aparte del
 * stock a proposito: el stock teorico puede no cuadrar, o algo puede hacer falta antes de llegar
 * al minimo (un pedido grande, una promocion), o ni siquiera ser un insumo (bolsas, jabon...).
 * Cada entrada es un insumo del inventario o un texto libre.
 */
export type ShoppingUrgency = "URGENTE" | "PRONTO" | "NORMAL";
const URGENCIES: ShoppingUrgency[] = ["URGENTE", "PRONTO", "NORMAL"];

export interface ShoppingItemDoc {
  _id: Types.ObjectId;
  supplyId?: Types.ObjectId;
  // Texto libre; con insumo, su nombre al apuntarlo (se muestra el actual del insumo).
  name: string;
  // Para no apuntar dos veces lo mismo mientras este pendiente.
  nameKey: string;
  urgency: ShoppingUrgency;
  note?: string; // cuanto, de que marca...
  status: "PENDIENTE" | "COMPRADO";
  addedByStaffId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  boughtAt?: Date;
  boughtByStaffId?: Types.ObjectId;
  // Lo que se sumo al stock al marcarlo comprado (entrada "compra"); para mostrarlo y deshacerlo.
  stockQty?: number;
}

const shoppingItemSchema = new Schema<ShoppingItemDoc>({
  supplyId: { type: Schema.Types.ObjectId, ref: "Supply" },
  name: { type: String, required: true, trim: true, maxlength: 60 },
  nameKey: { type: String, required: true },
  urgency: { type: String, enum: URGENCIES, required: true },
  note: { type: String, trim: true, maxlength: 120 },
  status: { type: String, enum: ["PENDIENTE", "COMPRADO"], required: true, default: "PENDIENTE" },
  addedByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  createdAt: { type: Date, default: () => new Date() },
  updatedAt: { type: Date, default: () => new Date() },
  boughtAt: { type: Date },
  boughtByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  stockQty: { type: Number, min: 0 },
});
// Una sola entrada pendiente por cosa: si dos personas apuntan lo mismo, se actualiza la que hay.
shoppingItemSchema.index({ nameKey: 1 }, { unique: true, partialFilterExpression: { status: "PENDIENTE" } });
shoppingItemSchema.index({ status: 1, boughtAt: -1 });

export const ShoppingItem = model<ShoppingItemDoc>("ShoppingItem", shoppingItemSchema);

// Lo comprado se sigue viendo un rato, por si se marco por error.
const BOUGHT_VISIBLE_MS = 24 * 60 * 60 * 1000;
const URGENCY_RANK: Record<ShoppingUrgency, number> = { URGENTE: 0, PRONTO: 1, NORMAL: 2 };
const ANY_STAFF = ["barra", "gestion"] as const;

export const shoppingTypeDefs = /* GraphQL */ `
  """Urgente: hace falta ya. Pronto: en la proxima compra. Normal: cuando se pueda."""
  enum ShoppingUrgency {
    URGENTE
    PRONTO
    NORMAL
  }

  enum ShoppingStatus {
    PENDIENTE
    COMPRADO
  }

  """Algo que hay que comprar: un insumo del inventario o un texto libre."""
  type ShoppingItem {
    id: ID!
    """Vacio si es texto libre."""
    supply: Supply
    """El nombre actual del insumo, o el texto libre."""
    name: String!
    urgency: ShoppingUrgency!
    note: String
    status: ShoppingStatus!
    addedByName: String
    createdAt: String!
    boughtAt: String
    boughtByName: String
    """Lo que se sumo al stock al comprarlo (en la unidad base del insumo); vacio si no se sumo nada."""
    stockQty: Float
  }

  extend type Query {
    """Barra y Gestion: lo pendiente (de mas a menos urgente) y lo comprado en las ultimas 24 horas."""
    shoppingList: [ShoppingItem!]!
  }

  extend type Mutation {
    """
    Barra y Gestion: apunta un insumo (supplyId) o un texto libre (name). Si ya estaba pendiente,
    se actualizan su urgencia y su nota.
    """
    addShoppingItem(supplyId: ID, name: String, urgency: ShoppingUrgency!, note: String): ShoppingItem!
    """Cambia algo pendiente. Con supplyId o name pasa a ser otra cosa (como al apuntarla); sin ellos, solo su urgencia y su nota."""
    updateShoppingItem(id: ID!, urgency: ShoppingUrgency!, note: String, supplyId: ID, name: String): ShoppingItem!
    """
    bought true: comprado; con qty (solo insumos, en su unidad base) ademas suma esa cantidad al
    stock como una entrada de compra. bought false: vuelve a la lista (marcado por error) y, si se
    habia sumado al stock, lo resta con un ajuste.
    """
    setShoppingItemBought(id: ID!, bought: Boolean!, qty: Float): ShoppingItem!
    """Para lo apuntado por error."""
    removeShoppingItem(id: ID!): Boolean!
  }
`;

function checkUrgency(urgency: string): ShoppingUrgency {
  if (!URGENCIES.includes(urgency as ShoppingUrgency)) throw new Error("Urgencia no valida");
  return urgency as ShoppingUrgency;
}

function cleanNote(note: string | null | undefined) {
  const value = note?.trim().replace(/\s+/g, " ") ?? "";
  if (value.length > 120) throw new Error("La nota no puede pasar de 120 caracteres");
  return value || undefined;
}

/** Que se apunta: un insumo (por su id, o porque el texto es su nombre) o un texto libre. */
async function resolveTarget(args: { supplyId?: string | null; name?: string | null }) {
  let supply: { _id: Types.ObjectId; name: string } | null;
  let name = "";
  if (args.supplyId) {
    if (!Types.ObjectId.isValid(args.supplyId)) throw new Error("Insumo no encontrado");
    supply = await Supply.findById(args.supplyId).select("name").lean();
    if (!supply) throw new Error("Insumo no encontrado");
  } else {
    name = args.name?.trim().replace(/\s+/g, " ") ?? "";
    if (!name) throw new Error("Indica que hay que comprar");
    if (name.length > 60) throw new Error("El nombre no puede pasar de 60 caracteres");
    supply = await Supply.findOne({ nameKey: supplyNameKey(name) }).select("name").lean();
  }
  // Un insumo se identifica por su id (aunque se renombre); el texto libre, por el texto.
  return supply
    ? { supplyId: supply._id, name: supply.name, nameKey: `supply:${supply._id}` }
    : { supplyId: undefined, name, nameKey: supplyNameKey(name) };
}

async function findItem(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new Error("No esta en la lista");
  const item = await ShoppingItem.findById(id);
  if (!item) throw new Error("No esta en la lista");
  return item;
}

export const shoppingResolvers = {
  Query: {
    shoppingList: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, [...ANY_STAFF]);
      const items = await ShoppingItem.find({
        $or: [{ status: "PENDIENTE" }, { status: "COMPRADO", boughtAt: { $gte: new Date(Date.now() - BOUGHT_VISIBLE_MS) } }],
      }).lean();
      // Pendiente primero, de mas a menos urgente y lo mas antiguo antes; luego lo comprado, lo ultimo primero.
      return items.sort((a, b) => {
        if (a.status !== b.status) return a.status === "PENDIENTE" ? -1 : 1;
        if (a.status === "COMPRADO") return b.boughtAt!.getTime() - a.boughtAt!.getTime();
        return URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || a.createdAt.getTime() - b.createdAt.getTime();
      });
    },
  },

  Mutation: {
    addShoppingItem: async (
      _: unknown,
      args: { supplyId?: string | null; name?: string | null; urgency: string; note?: string | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      const urgency = checkUrgency(args.urgency);
      const note = cleanNote(args.note);
      const { supplyId, name, nameKey } = await resolveTarget(args);
      const now = new Date();
      const update = {
        $set: { urgency, updatedAt: now, ...(note ? { note } : {}) },
        ...(note ? {} : { $unset: { note: 1 } }),
        $setOnInsert: {
          name,
          nameKey,
          status: "PENDIENTE",
          createdAt: now,
          addedByStaffId: new Types.ObjectId(staff.id),
          ...(supplyId ? { supplyId } : {}),
        },
      };
      try {
        return await ShoppingItem.findOneAndUpdate({ nameKey, status: "PENDIENTE" }, update, { new: true, upsert: true }).lean();
      } catch (err) {
        // Dos personas apuntando lo mismo a la vez: la segunda actualiza la entrada de la primera.
        if (!isDuplicateKeyError(err)) throw err;
        return ShoppingItem.findOneAndUpdate({ nameKey, status: "PENDIENTE" }, update, { new: true }).lean();
      }
    },

    updateShoppingItem: async (
      _: unknown,
      args: { id: string; urgency: string; note?: string | null; supplyId?: string | null; name?: string | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, [...ANY_STAFF]);
      const item = await findItem(args.id);
      if (item.status !== "PENDIENTE") throw new Error(`«${item.name}» ya esta comprado`);
      const urgency = checkUrgency(args.urgency);
      const note = cleanNote(args.note);
      const target = args.supplyId || args.name != null ? await resolveTarget(args) : null;
      const unset = { ...(note ? {} : { note: 1 }), ...(target && !target.supplyId ? { supplyId: 1 } : {}) };
      try {
        // Solo si sigue pendiente: comprado, su insumo ya cuenta para el stock y no puede cambiar.
        const updated = await ShoppingItem.findOneAndUpdate(
          { _id: item._id, status: "PENDIENTE" },
          {
            $set: {
              urgency,
              updatedAt: new Date(),
              ...(note ? { note } : {}),
              ...(target ? { name: target.name, nameKey: target.nameKey, ...(target.supplyId ? { supplyId: target.supplyId } : {}) } : {}),
            },
            ...(Object.keys(unset).length ? { $unset: unset } : {}),
          },
          { new: true }
        ).lean();
        if (!updated) throw new Error(`«${item.name}» ya no esta pendiente`);
        return updated;
      } catch (err) {
        if (target && isDuplicateKeyError(err)) throw new Error(`«${target.name}» ya esta en la lista`);
        throw err;
      }
    },

    setShoppingItemBought: async (
      _: unknown,
      args: { id: string; bought: boolean; qty?: number | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, [...ANY_STAFF]);
      const item = await findItem(args.id);
      const now = new Date();
      if (args.bought) {
        if (item.status === "COMPRADO") return item.toObject();
        let qty: number | undefined;
        if (args.qty != null) {
          if (!item.supplyId) throw new Error(`«${item.name}» no es un insumo del inventario: no se puede sumar al stock`);
          qty = positiveQty(args.qty);
          const supply = await Supply.findById(item.supplyId).select("name active").lean();
          if (!supply) throw new Error("Insumo no encontrado");
          if (!supply.active) throw new Error(`«${supply.name}» esta desactivado`);
        }
        // Atomico: si dos personas lo marcan a la vez, solo una lo consigue (y solo una suma al stock).
        const updated = await ShoppingItem.findOneAndUpdate(
          { _id: item._id, status: "PENDIENTE" },
          {
            $set: {
              status: "COMPRADO",
              boughtAt: now,
              boughtByStaffId: new Types.ObjectId(staff.id),
              updatedAt: now,
              ...(qty ? { stockQty: qty } : {}),
            },
          },
          { new: true }
        ).lean();
        if (!updated) return (await findItem(args.id)).toObject();
        if (qty) {
          try {
            await applyMovement({ supplyId: item.supplyId!, delta: qty, reason: "compra", staffId: staff.id, note: "Lista de la compra" });
          } catch (err) {
            // Sin la entrada, el item no puede decir que se sumo al stock.
            await ShoppingItem.updateOne({ _id: item._id }, { $unset: { stockQty: 1 } });
            throw err;
          }
        }
        return updated;
      }

      if (item.status === "PENDIENTE") return item.toObject();
      // Si entretanto alguien lo volvio a apuntar, no puede haber dos pendientes iguales.
      if (await ShoppingItem.exists({ nameKey: item.nameKey, status: "PENDIENTE" })) {
        throw new Error(`«${item.name}» ya esta otra vez en la lista`);
      }
      const updated = await ShoppingItem.findOneAndUpdate(
        { _id: item._id, status: "COMPRADO" },
        { $set: { status: "PENDIENTE", updatedAt: now }, $unset: { boughtAt: 1, boughtByStaffId: 1, stockQty: 1 } },
        { new: true }
      ).lean();
      if (!updated) return (await findItem(args.id)).toObject();
      // El ledger no se edita ni se borra: lo sumado se compensa con un ajuste.
      if (item.stockQty && item.supplyId) {
        await applyMovement({
          supplyId: item.supplyId,
          delta: -item.stockQty,
          reason: "ajuste",
          staffId: staff.id,
          note: "Compra deshecha (lista de la compra)",
        });
      }
      return updated;
    },

    removeShoppingItem: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, [...ANY_STAFF]);
      const item = await findItem(args.id);
      await item.deleteOne();
      return true;
    },
  },

  ShoppingItem: {
    id: (doc: ShoppingItemDoc) => doc._id.toString(),
    supply: async (doc: ShoppingItemDoc) => (doc.supplyId ? await Supply.findById(doc.supplyId).lean().exec() : null),
    name: async (doc: ShoppingItemDoc) => {
      if (!doc.supplyId) return doc.name;
      const supply = await Supply.findById(doc.supplyId).select("name").lean();
      return supply?.name ?? doc.name;
    },
    note: (doc: ShoppingItemDoc) => doc.note ?? null,
    addedByName: async (doc: ShoppingItemDoc) =>
      doc.addedByStaffId ? (await StaffUser.findById(doc.addedByStaffId).select("name").lean())?.name ?? null : null,
    boughtByName: async (doc: ShoppingItemDoc) =>
      doc.boughtByStaffId ? (await StaffUser.findById(doc.boughtByStaffId).select("name").lean())?.name ?? null : null,
    createdAt: (doc: ShoppingItemDoc) => doc.createdAt.toISOString(),
    boughtAt: (doc: ShoppingItemDoc) => doc.boughtAt?.toISOString() ?? null,
    stockQty: (doc: ShoppingItemDoc) => doc.stockQty ?? null,
  },
};
