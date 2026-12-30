import { Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { Preparation, Supply } from "../inventory/model";
import { recordCostChange, recordOfferChange } from "../costs/model";
import { MAX_QTY, roundQty } from "../inventory/stock";
import { MAX_SUPPLIER_PRICES, removeSupplierFile, Supplier, SupplierDoc, SupplierKind, SupplierPriceDoc } from "./model";

const gestion = (ctx: GraphQLContext) => requireStaff(ctx, ["gestion"]);

async function find(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new Error("Proveedor no encontrado");
  const doc = await Supplier.findById(id);
  if (!doc) throw new Error("Proveedor no encontrado");
  return doc;
}

const clean = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || undefined;

function supplierFields(input: { name: string; kind?: SupplierKind | null; contactName?: string | null; phone?: string | null; email?: string | null; notes?: string | null }) {
  const name = input.name.trim();
  if (!name) throw new Error("Escribe el nombre del proveedor");
  if (name.length > 120) throw new Error("El nombre es demasiado largo");
  const email = clean(input.email, 200)?.toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("El email no es válido");
  return {
    name,
    ...(input.kind ? { kind: input.kind } : {}),
    contactName: clean(input.contactName, 120),
    phone: clean(input.phone, 40),
    email,
    notes: clean(input.notes, 1000),
  };
}

function priceFields(input: { product: string; presentation?: string | null; priceCents: number; notes?: string | null }) {
  const product = input.product.trim();
  if (!product) throw new Error("Escribe el producto");
  if (product.length > 120) throw new Error("El nombre del producto es demasiado largo");
  if (!Number.isInteger(input.priceCents) || input.priceCents < 0) throw new Error("Escribe el precio en pesos, sin decimales");
  return { product, presentation: clean(input.presentation, 60), priceCents: input.priceCents, notes: clean(input.notes, 200) };
}

/** Los campos opcionales vacios se quitan del documento (set con undefined no los borra). */
function assignOptional(target: any, fields: Record<string, unknown>) {
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) target.set(key, undefined);
    else target.set(key, value);
  }
}

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : null);

function findPrice(doc: Pick<SupplierDoc, "prices">, priceId: string) {
  const price = doc.prices.find((p) => p._id.toString() === priceId);
  if (!price) throw new Error("Precio no encontrado");
  return price;
}

/** El precio de referencia de un insumo, copiado del de su proveedor habitual (ver Supply). */
const reference = (p: SupplierPriceDoc) => ({ packPriceCents: p.priceCents, packQty: p.packQty, priceUpdatedAt: p.priceUpdatedAt });

/** Dejan de ser el precio habitual de su insumo, que se queda con el ultimo como puesto a mano. */
const releaseMain = (priceIds: Types.ObjectId[], exceptSupply?: Types.ObjectId) =>
  Supply.updateMany(
    { supplierPriceId: { $in: priceIds }, ...(exceptSupply ? { _id: { $ne: exceptSupply } } : {}) },
    { $unset: { supplierPriceId: 1 } }
  );

/** Cuales de estos precios son el habitual de su insumo. */
async function mainPriceIds(docs: SupplierDoc[]) {
  const ids = docs.flatMap((d) => d.prices.filter((p) => p.supplyId).map((p) => p._id));
  if (!ids.length) return new Set<string>();
  const supplies = await Supply.find({ supplierPriceId: { $in: ids } }).select("supplierPriceId").lean();
  return new Set(supplies.map((s) => String(s.supplierPriceId)));
}

const priceToGraphQL = (p: SupplierPriceDoc, mains: Set<string>) => ({
  id: p._id.toString(),
  product: p.product,
  presentation: p.presentation ?? null,
  priceCents: p.priceCents,
  notes: p.notes ?? null,
  previousPriceCents: p.previousPriceCents ?? null,
  priceUpdatedAt: iso(p.priceUpdatedAt),
  supplyId: p.supplyId?.toString() ?? null,
  packQty: p.packQty ?? null,
  main: mains.has(p._id.toString()),
});

const toGraphQL = async (doc: SupplierDoc) => supplierToGraphQL(doc, await mainPriceIds([doc]));

function supplierToGraphQL(doc: SupplierDoc, mains: Set<string>) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    kind: doc.kind ?? "PRODUCTOS",
    contactName: doc.contactName ?? null,
    phone: doc.phone ?? null,
    email: doc.email ?? null,
    notes: doc.notes ?? null,
    // Por producto, para encontrarlos de un vistazo.
    prices: [...doc.prices]
      .sort((a, b) => a.product.localeCompare(b.product, "es"))
      .map((p) => priceToGraphQL(p, mains)),
    // Los mas recientes primero.
    files: [...doc.files]
      .sort((a, b) => +b.uploadedAt - +a.uploadedAt)
      .map((f) => ({
        id: f._id.toString(),
        fileName: f.fileName,
        mimeType: f.mimeType,
        size: f.size,
        uploadedAt: iso(f.uploadedAt),
        uploadedByName: f.uploadedByName ?? null,
      })),
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
  };
}

export const suppliersResolvers = {
  Query: {
    suppliers: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      gestion(ctx);
      const docs = await Supplier.find().collation({ locale: "es", strength: 1 }).sort({ name: 1 }).lean<SupplierDoc[]>();
      const mains = await mainPriceIds(docs);
      return docs.map((d) => supplierToGraphQL(d, mains));
    },
    supplyOffers: async (_: unknown, args: { supplyId: string }, ctx: GraphQLContext) => {
      gestion(ctx);
      if (!Types.ObjectId.isValid(args.supplyId)) return [];
      const docs = await Supplier.find({ "prices.supplyId": args.supplyId }).lean<SupplierDoc[]>();
      const mains = await mainPriceIds(docs);
      return docs
        .flatMap((d) =>
          d.prices
            .filter((p) => p.supplyId?.toString() === args.supplyId && p.packQty)
            .map((p) => ({ supplierId: d._id.toString(), supplierName: d.name, price: priceToGraphQL(p, mains), unit: p.priceCents / p.packQty! }))
        )
        .sort((a, b) => a.unit - b.unit);
    },
  },
  Mutation: {
    createSupplier: async (_: unknown, args: { input: Parameters<typeof supplierFields>[0] }, ctx: GraphQLContext) => {
      gestion(ctx);
      const doc = await Supplier.create(supplierFields(args.input));
      return toGraphQL(doc.toObject());
    },
    updateSupplier: async (_: unknown, args: { id: string; input: Parameters<typeof supplierFields>[0] }, ctx: GraphQLContext) => {
      gestion(ctx);
      const doc = await find(args.id);
      assignOptional(doc, supplierFields(args.input));
      await doc.save();
      return toGraphQL(doc.toObject());
    },
    deleteSupplier: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      gestion(ctx);
      const doc = await find(args.id);
      await doc.deleteOne();
      await releaseMain(doc.prices.map((p) => p._id));
      for (const f of doc.files) removeSupplierFile(f.storedName);
      return true;
    },
    addSupplierPrice: async (_: unknown, args: { supplierId: string; input: Parameters<typeof priceFields>[0] }, ctx: GraphQLContext) => {
      gestion(ctx);
      const fields = priceFields(args.input);
      const doc = await find(args.supplierId);
      if (doc.prices.length >= MAX_SUPPLIER_PRICES) throw new Error(`Como mucho ${MAX_SUPPLIER_PRICES} precios por proveedor`);
      doc.prices.push({ ...fields, priceUpdatedAt: new Date() } as any);
      await doc.save();
      return toGraphQL(doc.toObject());
    },
    updateSupplierPrice: async (
      _: unknown,
      args: { supplierId: string; priceId: string; input: Parameters<typeof priceFields>[0] },
      ctx: GraphQLContext
    ) => {
      gestion(ctx);
      const fields = priceFields(args.input);
      const doc = await find(args.supplierId);
      const price = findPrice(doc, args.priceId);
      if (price.supplyId && !fields.priceCents) throw new Error("Está enlazado a un insumo: su precio no puede ser 0");
      const fromCents = price.priceCents;
      if (price.priceCents !== fields.priceCents) {
        price.previousPriceCents = price.priceCents;
        price.priceUpdatedAt = new Date();
      }
      assignOptional(price, fields);
      await doc.save();
      // Si es el habitual de su insumo, su coste (y el de las recetas) cambia con el.
      const supply = price.supplyId
        ? await Supply.findOneAndUpdate({ _id: price.supplyId, supplierPriceId: price._id }, { $set: reference(price) }).lean()
        : null;
      if (price.priceCents !== fromCents) await recordOfferChange(doc, price, fromCents, !!supply);
      return toGraphQL(doc.toObject());
    },
    linkSupplierPrice: async (
      _: unknown,
      args: { supplierId: string; priceId: string; supplyId: string; packQty: number; main: boolean },
      ctx: GraphQLContext
    ) => {
      gestion(ctx);
      const doc = await find(args.supplierId);
      const price = findPrice(doc, args.priceId);
      const supply = Types.ObjectId.isValid(args.supplyId) ? await Supply.findById(args.supplyId).lean() : null;
      if (!supply) throw new Error("Insumo no encontrado");
      if (await Preparation.exists({ supplyId: supply._id })) {
        throw new Error("Es una elaboración: su coste sale de su receta, no de un proveedor");
      }
      const packQty = roundQty(args.packQty);
      if (!Number.isFinite(packQty) || packQty <= 0 || packQty > MAX_QTY) throw new Error("Indica cuánto trae");
      if (!price.priceCents) throw new Error("Pon antes su precio: ahora es 0");
      price.supplyId = supply._id;
      price.packQty = packQty;
      await doc.save();
      // Si era el habitual de otro insumo (o se le quita), deja de serlo.
      await releaseMain([price._id], args.main ? supply._id : undefined);
      if (args.main) {
        await Supply.updateOne({ _id: supply._id }, { $set: { supplierPriceId: price._id, ...reference(price) } });
        await recordCostChange("habitual", supply, reference(price), { doc, price });
      }
      return toGraphQL(doc.toObject());
    },
    unlinkSupplierPrice: async (_: unknown, args: { supplierId: string; priceId: string }, ctx: GraphQLContext) => {
      gestion(ctx);
      const doc = await find(args.supplierId);
      const price = findPrice(doc, args.priceId);
      assignOptional(price, { supplyId: undefined, packQty: undefined });
      await doc.save();
      await releaseMain([price._id]);
      return toGraphQL(doc.toObject());
    },
    deleteSupplierPrice: async (_: unknown, args: { supplierId: string; priceId: string }, ctx: GraphQLContext) => {
      gestion(ctx);
      const doc = await find(args.supplierId);
      const price = findPrice(doc, args.priceId);
      doc.prices = doc.prices.filter((p) => p !== price) as any;
      await doc.save();
      await releaseMain([price._id]);
      return toGraphQL(doc.toObject());
    },
    deleteSupplierFile: async (_: unknown, args: { supplierId: string; fileId: string }, ctx: GraphQLContext) => {
      gestion(ctx);
      if (!Types.ObjectId.isValid(args.supplierId) || !Types.ObjectId.isValid(args.fileId)) throw new Error("Archivo no encontrado");
      // Atomico: con dos borrados a la vez, solo uno lo encuentra y borra el archivo del disco.
      const before = await Supplier.findOneAndUpdate(
        { _id: args.supplierId, "files._id": args.fileId },
        { $pull: { files: { _id: new Types.ObjectId(args.fileId) } } },
        { new: false }
      ).lean<SupplierDoc>();
      if (!before) throw new Error("Archivo no encontrado");
      const removed = before.files.find((f) => f._id.toString() === args.fileId);
      if (removed) removeSupplierFile(removed.storedName);
      return toGraphQL((await find(args.supplierId)).toObject());
    },
  },
};
