import { Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { MAX_SUPPLIER_PRICES, removeSupplierFile, Supplier, SupplierDoc } from "./model";

const gestion = (ctx: GraphQLContext) => requireStaff(ctx, ["gestion"]);

async function find(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new Error("Proveedor no encontrado");
  const doc = await Supplier.findById(id);
  if (!doc) throw new Error("Proveedor no encontrado");
  return doc;
}

const clean = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || undefined;

function supplierFields(input: { name: string; contactName?: string | null; phone?: string | null; email?: string | null; notes?: string | null }) {
  const name = input.name.trim();
  if (!name) throw new Error("Escribe el nombre del proveedor");
  if (name.length > 120) throw new Error("El nombre es demasiado largo");
  const email = clean(input.email, 200)?.toLowerCase();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("El email no es válido");
  return {
    name,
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

function toGraphQL(doc: SupplierDoc) {
  return {
    id: doc._id.toString(),
    name: doc.name,
    contactName: doc.contactName ?? null,
    phone: doc.phone ?? null,
    email: doc.email ?? null,
    notes: doc.notes ?? null,
    // Por producto, para encontrarlos de un vistazo.
    prices: [...doc.prices]
      .sort((a, b) => a.product.localeCompare(b.product, "es"))
      .map((p) => ({
        id: p._id.toString(),
        product: p.product,
        presentation: p.presentation ?? null,
        priceCents: p.priceCents,
        notes: p.notes ?? null,
        previousPriceCents: p.previousPriceCents ?? null,
        priceUpdatedAt: iso(p.priceUpdatedAt),
      })),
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
      return docs.map(toGraphQL);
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
      const price = doc.prices.find((p) => p._id.toString() === args.priceId);
      if (!price) throw new Error("Precio no encontrado");
      if (price.priceCents !== fields.priceCents) {
        price.previousPriceCents = price.priceCents;
        price.priceUpdatedAt = new Date();
      }
      assignOptional(price, fields);
      await doc.save();
      return toGraphQL(doc.toObject());
    },
    deleteSupplierPrice: async (_: unknown, args: { supplierId: string; priceId: string }, ctx: GraphQLContext) => {
      gestion(ctx);
      const doc = await find(args.supplierId);
      const before = doc.prices.length;
      doc.prices = doc.prices.filter((p) => p._id.toString() !== args.priceId) as any;
      if (doc.prices.length === before) throw new Error("Precio no encontrado");
      await doc.save();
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
