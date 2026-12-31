import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { Types } from "mongoose";
import { GraphQLContext, requireCustomer, requireStaff } from "../../graphql/context";
import { UPLOAD_DIR } from "../uploads/router";
import { MenuItem } from "../menu/model";
import { Order } from "../orders/model";
import { StaffUser, User } from "../users/model";
import { awardPhotoStamp, photoStampFits } from "../loyalty/redemption";
import { removeImageIfUnused } from "../uploads/cleanup";
import { clearTileVideo, setTileVideo } from "./tileVideo";
import {
  CustomerPhoto,
  CustomerPhotoDoc,
  MAX_PENDING_PHOTOS,
  PHOTO_REJECT_REASON_MAX,
  PHOTO_SUGGESTION_MAX_AGE_HOURS,
  PhotoStatus,
  removePhotoFile,
  renamePhotoFile,
  STAFF_PHOTO_AUTHOR_LABEL,
} from "./model";

/** "Ana Torres" -> "Ana T."; un solo nombre, tal cual. Lo que se publica bajo la foto. */
export function authorLabel(name: string) {
  const [first, ...rest] = name.trim().split(/\s+/);
  const last = rest.find((w) => /\p{L}/u.test(w));
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

/** Clientes, pedidos, personal e imagen actual de los productos de una lista de fotos, con una consulta por coleccion. */
async function loadRefs(photos: CustomerPhotoDoc[]) {
  const ids = (key: "customerId" | "orderId" | "staffId" | "reviewedByStaffId" | "menuItemId") => [
    ...new Set(photos.map((p) => p[key]?.toString()).filter((x): x is string => !!x)),
  ];
  const [users, orders, staff, items] = await Promise.all([
    User.find({ _id: { $in: ids("customerId") } }).select("name customerCode deletedAt").lean(),
    Order.find({ _id: { $in: ids("orderId") } }).select("code").lean(),
    StaffUser.find({ _id: { $in: [...ids("reviewedByStaffId"), ...ids("staffId")] } }).select("name").lean(),
    MenuItem.find({ _id: { $in: ids("menuItemId") } }).select("imageUrl tileVideo").lean(),
  ]);
  return {
    user: new Map(users.map((u) => [u._id.toString(), u])),
    orderCode: new Map(orders.map((o) => [o._id.toString(), o.code])),
    staffName: new Map(staff.map((s) => [s._id.toString(), s.name])),
    itemImage: new Map(items.map((i) => [i._id.toString(), i.imageUrl ?? null])),
    tileVideos: new Set(items.map((i) => i.tileVideo?.photoId.toString())),
  };
}

/** Es la principal solo si el producto sigue teniendo su copia (gana el ultimo cambio de imagen). Un video, si es el de su casilla. */
function isUsedAsMain(p: CustomerPhotoDoc, refs: Awaited<ReturnType<typeof loadRefs>>) {
  if (p.mediaType === "VIDEO") return refs.tileVideos.has(p._id.toString());
  return !!p.mainCopyUrl && refs.itemImage.get(p.menuItemId.toString()) === p.mainCopyUrl;
}

function toStaffPhoto(p: CustomerPhotoDoc, refs: Awaited<ReturnType<typeof loadRefs>>) {
  const user = p.customerId ? refs.user.get(p.customerId.toString()) : undefined;
  return {
    id: p._id.toString(),
    url: p.url ?? null,
    ...media(p),
    menuItemId: p.menuItemId.toString(),
    menuItemName: p.menuItemName,
    orderCode: p.orderId ? refs.orderCode.get(p.orderId.toString()) ?? null : null,
    fromStaff: !!p.staffId,
    customerName: p.staffId ? refs.staffName.get(p.staffId.toString()) ?? "Personal" : user?.name ?? "Cliente",
    customerCode: user?.customerCode ?? null,
    status: p.status,
    rejectReason: p.rejectReason ?? null,
    stampAwarded: !!p.stampAwarded,
    usedAsMain: isUsedAsMain(p, refs),
    reviewedByName: p.reviewedByStaffId ? refs.staffName.get(p.reviewedByStaffId.toString()) ?? null : null,
    reviewedAt: p.reviewedAt ? new Date(p.reviewedAt).toISOString() : null,
    createdAt: new Date(p.createdAt).toISOString(),
  };
}

/** Tipo y miniatura (los videos tienen su fotograma; las fotos, la propia foto). */
function media(p: CustomerPhotoDoc) {
  return { mediaType: p.mediaType ?? "FOTO", posterUrl: p.posterUrl ?? null, processing: !!p.processing };
}

// Los videos que aun se estan convirtiendo no se moderan todavia.
const READY = { processing: { $ne: true } };

const id = (value: string) => {
  if (!Types.ObjectId.isValid(value)) throw new Error("Identificador no valido");
  return new Types.ObjectId(value);
};

export const photosResolvers = {
  Query: {
    productPhotos: async (_: unknown, args: { menuItemId: string; limit?: number | null }) => {
      const limit = Math.min(Math.max(args.limit ?? 12, 1), 30);
      const photos = await CustomerPhoto.find({ menuItemId: id(args.menuItemId), status: "APROBADA" })
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
      const refs = await loadRefs(photos);
      return photos.map((p) => {
        const user = p.customerId ? refs.user.get(p.customerId.toString()) : undefined;
        return {
          id: p._id.toString(),
          url: p.url,
          ...media(p),
          // Del personal: a nombre del local. Cuenta de cliente suprimida: la foto sigue publicada
          // (lo autorizo), pero ya sin su nombre.
          authorLabel: p.staffId ? STAFF_PHOTO_AUTHOR_LABEL : user && !user.deletedAt ? authorLabel(user.name) : null,
          createdAt: new Date(p.createdAt).toISOString(),
        };
      });
    },

    myProductPhotos: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      const photos = await CustomerPhoto.find({ customerId }).sort({ createdAt: -1 }).limit(100).lean();
      const refs = await loadRefs(photos);
      return photos.map((p) => ({
        id: p._id.toString(),
        url: p.url ?? null,
        ...media(p),
        menuItemName: p.menuItemName,
        orderCode: p.orderId ? refs.orderCode.get(p.orderId.toString()) ?? null : null,
        status: p.status,
        rejectReason: p.rejectReason ?? null,
        usedAsMain: isUsedAsMain(p, refs),
        createdAt: new Date(p.createdAt).toISOString(),
      }));
    },

    myPhotoSuggestion: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      const since = new Date(Date.now() - PHOTO_SUGGESTION_MAX_AGE_HOURS * 60 * 60 * 1000);
      const order = await Order.findOne({ customerId, status: "ENTREGADO", deliveredAt: { $gte: since } })
        .sort({ deliveredAt: -1 })
        .select("items")
        .lean();
      if (!order) return null;
      const itemIds = order.items.map((i) => i.menuItemId);
      const [items, sent, pending] = await Promise.all([
        MenuItem.find({ _id: { $in: itemIds }, available: true }).select("imageUrl realPhoto priceCents").lean(),
        // Ya mando una de ese producto en este pedido, o en otro y no se ha rechazado: no se insiste.
        CustomerPhoto.find({
          customerId,
          menuItemId: { $in: itemIds },
          $or: [{ orderId: order._id }, { status: { $ne: "RECHAZADA" } }],
        }).select("menuItemId").lean(),
        CustomerPhoto.countDocuments({ customerId, status: "PENDIENTE" }),
      ]);
      if (pending >= MAX_PENDING_PHOTOS) return null;
      const alreadySent = new Set(sent.map((p) => p.menuItemId.toString()));
      // Antes los que no tienen ninguna imagen que los de IA; entre iguales, el de mas precio (el
      // plato y no su adicion).
      const [item] = items
        .filter((i) => !(i.imageUrl && i.realPhoto) && !alreadySent.has(i._id.toString()))
        .sort((a, b) => Number(!!a.imageUrl) - Number(!!b.imageUrl) || b.priceCents - a.priceCents);
      if (!item) return null;
      return {
        orderId: order._id.toString(),
        menuItemId: item._id.toString(),
        menuItemName: order.items.find((i) => i.menuItemId.equals(item._id))!.name,
        hasImage: !!item.imageUrl,
        givesStamp: await photoStampFits(customerId),
      };
    },

    myStaffProductPhotos: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx);
      const photos = await CustomerPhoto.find({ staffId: staff.id }).sort({ createdAt: -1 }).limit(100).lean();
      const refs = await loadRefs(photos);
      return photos.map((p) => ({
        id: p._id.toString(),
        url: p.url ?? null,
        ...media(p),
        menuItemName: p.menuItemName,
        orderCode: null,
        status: p.status,
        rejectReason: p.rejectReason ?? null,
        usedAsMain: isUsedAsMain(p, refs),
        createdAt: new Date(p.createdAt).toISOString(),
      }));
    },

    productPhotosForReview: async (
      _: unknown,
      args: { status: PhotoStatus; limit?: number | null; offset?: number | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["gestion"]);
      const limit = Math.min(Math.max(args.limit ?? 24, 1), 60);
      const offset = Math.max(args.offset ?? 0, 0);
      const filter = { status: args.status, ...READY };
      // Pendientes en orden de llegada (la cola de moderacion); el resto, lo ultimo primero.
      const [total, photos] = await Promise.all([
        CustomerPhoto.countDocuments(filter),
        CustomerPhoto.find(filter)
          .sort({ createdAt: args.status === "PENDIENTE" ? 1 : -1 })
          .skip(offset)
          .limit(limit)
          .lean(),
      ]);
      const refs = await loadRefs(photos);
      return { total, items: photos.map((p) => toStaffPhoto(p, refs)) };
    },

    pendingProductPhotosCount: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return CustomerPhoto.countDocuments({ status: "PENDIENTE", ...READY });
    },
  },

  Mutation: {
    withdrawProductPhoto: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      const photo = await CustomerPhoto.findOneAndDelete({ _id: id(args.id), customerId });
      if (!photo) throw new Error("Foto no encontrada");
      // Si se uso como foto principal, la del producto es una copia y se queda (ver setAsMain).
      await removePhotoFile(photo.url, UPLOAD_DIR);
      return true;
    },

    withdrawStaffProductPhoto: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx);
      // Solo el autor, este como este (como withdrawProductPhoto). Si se uso como foto principal, la
      // del producto es una copia y se queda (ver setAsMain).
      const photo = await CustomerPhoto.findOneAndDelete({ _id: id(args.id), staffId: staff.id });
      if (!photo) throw new Error("Foto no encontrada");
      // Un video aun convirtiendose: la conversion ve que ya no esta y borra lo suyo (photos/video.ts).
      await removePhotoFile(photo.url, UPLOAD_DIR);
      await removePhotoFile(photo.posterUrl, UPLOAD_DIR);
      // El de la casilla de la carta si se quita: sin el registro, gestion no tendria donde quitarlo.
      await clearTileVideo(photo._id);
      return true;
    },

    moderateProductPhoto: async (
      _: unknown,
      args: { id: string; approve: boolean; reason?: string | null; setAsMain?: boolean | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["gestion"]);
      const photo = await CustomerPhoto.findById(id(args.id));
      if (!photo) throw new Error("Foto no encontrada");
      if (photo.processing) throw new Error("El vídeo aún se está procesando");
      const now = new Date();

      if (!args.approve) {
        if (photo.status === "RECHAZADA") throw new Error("La foto ya estaba rechazada");
        const reason = args.reason?.trim().slice(0, PHOTO_REJECT_REASON_MAX) || undefined;
        // Deja de publicarse, pero el archivo se queda: solo quien la envio puede borrarla (sigue en
        // sus fotos enviadas, con el motivo). Se renombra para que la URL que pudo ser publica (si
        // estaba aprobada) deje de servirla. El sello, si ya se dio, se queda: se gano al aprobarla.
        const oldUrl = photo.url;
        const newUrl = await renamePhotoFile(oldUrl, UPLOAD_DIR);
        // El fotograma de un video tambien: su URL era publica como miniatura.
        const newPoster = photo.posterUrl ? await renamePhotoFile(photo.posterUrl, UPLOAD_DIR) : undefined;
        photo.set({ status: "RECHAZADA", rejectReason: reason, url: newUrl, posterUrl: newPoster, reviewedByStaffId: staff.id, reviewedAt: now });
        try {
          await photo.save();
        } catch (err) {
          // Sin guardar, el registro sigue apuntando al nombre antiguo: se deja el archivo como estaba.
          if (oldUrl && newUrl) {
            const dir = path.join(UPLOAD_DIR, "photos");
            await fs.rename(path.join(dir, path.basename(newUrl)), path.join(dir, path.basename(oldUrl))).catch(() => {});
          }
          throw err;
        }
        await clearTileVideo(photo._id);
      } else {
        if (photo.status === "RECHAZADA" || !photo.url) throw new Error("Una foto rechazada ya no se puede aprobar");
        const wasPending = photo.status === "PENDIENTE";
        photo.set({ status: "APROBADA", rejectReason: undefined, reviewedByStaffId: staff.id, reviewedAt: now });
        if (wasPending) photo.approvedAt = now;

        // Un sello por producto y pedido, aunque el cliente mandara varias fotos de ese producto.
        // Las del personal no dan sellos.
        if (wasPending && photo.customerId && photo.orderId) {
          const alreadyAwarded = await CustomerPhoto.exists({
            customerId: photo.customerId,
            orderId: photo.orderId,
            menuItemId: photo.menuItemId,
            stampAwarded: true,
          });
          // Si la tarjeta ya tiene los sellos por foto que permite Configuracion, se publica sin sello.
          if (!alreadyAwarded) {
            const id = photo.menuItemId.toString();
            photo.stampAwarded = await awardPhotoStamp(photo.customerId.toString(), photo.orderId.toString(), { id, name: photo.menuItemName }, staff.id);
          }
        }

        // Foto principal: una copia en /uploads/ (como las que sube gestion en Carta), para que
        // retirar o rechazar la foto del cliente no deje la carta sin imagen. Reemplaza la que
        // hubiera (la ultima en cambiarse es la que vale) y borra su archivo si nadie mas lo usa.
        // Un video no es la foto principal: se ve en movimiento en la casilla de la carta.
        if (args.setAsMain && photo.mediaType === "VIDEO") await setTileVideo(photo);
        else if (args.setAsMain) {
          const ext = path.extname(photo.url);
          const copyUrl = `/uploads/${crypto.randomUUID()}${ext}`;
          await fs.copyFile(path.join(UPLOAD_DIR, "photos", path.basename(photo.url)), path.join(UPLOAD_DIR, path.basename(copyUrl)));
          const previous = await MenuItem.findOneAndUpdate({ _id: photo.menuItemId }, { $set: { imageUrl: copyUrl, realPhoto: true } }).select("imageUrl").lean();
          if (!previous) {
            await fs.unlink(path.join(UPLOAD_DIR, path.basename(copyUrl))).catch(() => {});
            throw new Error("El producto ya no existe en la carta");
          }
          photo.mainCopyUrl = copyUrl;
          await removeImageIfUnused(previous.imageUrl);
        }
        await photo.save();
      }

      const refs = await loadRefs([photo.toObject()]);
      return toStaffPhoto(photo.toObject(), refs);
    },

    removeTileVideo: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      await clearTileVideo(id(args.id));
      return true;
    },
  },
};
