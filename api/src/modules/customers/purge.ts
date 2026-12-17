import { Schema, model, Types } from "mongoose";
import { User, StaffUser } from "../users/model";
import { Order } from "../orders/model";
import { deleteClosedOrder } from "../orders/delete";
import { LoyaltyTransaction } from "../loyalty/model";
import { consumeRedeemCode } from "../loyalty/redeemCode";
import { Review } from "../reviews/model";
import { CustomerPhoto, removePhotoFile } from "../photos/model";
import { removeAvatarFile } from "../users/avatar";
import { SheetsExport } from "../sheets/model";
import { UPLOAD_DIR } from "../uploads/router";

/**
 * Borrado de clientes de prueba: la cuenta y todo lo suyo desaparecen como si nunca hubieran
 * existido. No es la supresion a peticion del titular (privacy: anonimiza y conserva los pedidos
 * por contabilidad): solo vale para cuentas que gestion ha marcado como de prueba.
 *
 * - Pedidos: cada uno con deleteClosedOrder (stock devuelto, sus sellos, opinion, fotos y su fila
 *   de la hoja de Google). Con pedidos aun en curso no se borra: hay que cerrarlos o cancelarlos.
 * - Lo que no cuelga de un pedido: ajustes de sellos, opiniones generales, fotos (tambien las
 *   publicadas en la carta), avatar y el codigo de canje que tenga activo.
 * - Los cierres de caja ya hechos no se tocan (son lo que se conto ese dia).
 * - Queda un registro (CustomerPurge) con quien lo borro y las cifras, sin datos personales.
 */

/** Correos que suelen ser de prueba: se sugieren en el panel, nunca se marcan solos. */
const TEST_EMAIL = /(@(.+\.)?(local|localhost|test|invalid|example)$|@example\.(com|net|org)$|\+(test|prueba)[^@]*@)/i;
export function looksLikeTestEmail(email: string | null | undefined) {
  return !!email && TEST_EMAIL.test(email.trim());
}

export interface CustomerPurgeDoc {
  _id: Types.ObjectId;
  customerCode: string;
  staffId: Types.ObjectId;
  staffName: string;
  orders: number;
  stampMovements: number;
  photos: number;
  reviews: number;
  createdAt: Date;
}

const customerPurgeSchema = new Schema<CustomerPurgeDoc>({
  customerCode: { type: String, required: true },
  staffId: { type: Schema.Types.ObjectId, required: true },
  staffName: { type: String, required: true },
  orders: { type: Number, required: true },
  stampMovements: { type: Number, required: true },
  photos: { type: Number, required: true },
  reviews: { type: Number, required: true },
  createdAt: { type: Date, default: () => new Date() },
});

export const CustomerPurge = model<CustomerPurgeDoc>("CustomerPurge", customerPurgeSchema);

/** Cerrado = se puede borrar del historial (mismo criterio que deleteClosedOrder). */
const CLOSED_ORDER = { $or: [{ status: "CANCELADO" as const }, { status: "ENTREGADO" as const, completedAt: { $ne: null } }] };

async function testCustomer(id: string) {
  if (!Types.ObjectId.isValid(id)) throw new Error("Cliente no encontrado");
  const user = await User.findOne({ _id: id, deletedAt: { $exists: false } }).lean();
  if (!user) throw new Error("Cliente no encontrado");
  if (!user.isTest) throw new Error("Solo se pueden borrar las cuentas marcadas como de prueba");
  return user;
}

/** Lo que se borraria, para enseñarlo antes de confirmar. */
export async function purgePreview(id: string) {
  const user = await testCustomer(id);
  const customerId = user._id;
  const orders = await Order.find({ customerId }).select("_id totalCents status completedAt").lean();
  const orderIds = orders.map((o) => o._id.toString());
  const closed = orders.filter((o) => o.status === "CANCELADO" || (o.status === "ENTREGADO" && !!o.completedAt));
  const [stampMovements, photos, publishedPhotos, reviews, sheetRows] = await Promise.all([
    LoyaltyTransaction.countDocuments({ customerId }),
    CustomerPhoto.countDocuments({ customerId }),
    CustomerPhoto.countDocuments({ customerId, status: "APROBADA" }),
    Review.countDocuments({ customerId }),
    SheetsExport.countDocuments({ orderId: { $in: orderIds }, status: "EXPORTADO" }),
  ]);
  return {
    orders: orders.length,
    openOrders: orders.length - closed.length,
    // Lo cobrado: entregados y cerrados (como "gastado" en la ficha)
    spentCents: closed.filter((o) => o.status === "ENTREGADO").reduce((n, o) => n + o.totalCents, 0),
    stampMovements,
    photos,
    publishedPhotos,
    reviews,
    sheetRows,
  };
}

export async function purgeTestCustomer(id: string, confirmCode: string, staffId: string) {
  const user = await testCustomer(id);
  if (confirmCode.trim().toUpperCase() !== user.customerCode.toUpperCase()) {
    throw new Error(`Escribe el código del cliente (${user.customerCode}) para confirmar`);
  }
  const customerId = user._id;
  const open = await Order.countDocuments({ customerId, $nor: [CLOSED_ORDER] });
  if (open) {
    throw new Error(`Tiene ${open} ${open === 1 ? "pedido" : "pedidos"} sin cerrar: ciérralos o cancélalos antes de borrarlo`);
  }

  // Cifras para el registro, antes de borrar (los pedidos se llevan sus sellos, opiniones y fotos)
  const [stampMovements, reviews, photoCount] = await Promise.all([
    LoyaltyTransaction.countDocuments({ customerId }),
    Review.countDocuments({ customerId }),
    CustomerPhoto.countDocuments({ customerId }),
  ]);

  // Pedidos uno a uno: cada borrado deja todo coherente aunque uno falle a mitad.
  const orders = await Order.find({ customerId }).select("_id").lean();
  for (const o of orders) await deleteClosedOrder(o._id.toString());

  // Lo que no cuelga de un pedido (o quedo de uno ya borrado)
  await LoyaltyTransaction.deleteMany({ customerId });
  await Review.deleteMany({ customerId });
  const photos = await CustomerPhoto.find({ customerId }).select("url").lean();
  await CustomerPhoto.deleteMany({ customerId });
  for (const p of photos) await removePhotoFile(p.url, UPLOAD_DIR);
  await removeAvatarFile(user.avatar, UPLOAD_DIR);
  await consumeRedeemCode(customerId.toString());

  await User.deleteOne({ _id: customerId });

  const staff = await StaffUser.findById(staffId).select("name").lean();
  await CustomerPurge.create({
    customerCode: user.customerCode,
    staffId,
    staffName: staff?.name ?? "Personal",
    orders: orders.length,
    stampMovements,
    photos: photoCount,
    reviews,
  });
  console.log(`[clientes] cuenta de prueba ${user.customerCode} borrada (${orders.length} pedidos)`);
  return { orders: orders.length, stampMovements, photos: photoCount, reviews };
}
