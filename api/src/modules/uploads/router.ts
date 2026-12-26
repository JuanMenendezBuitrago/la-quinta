import crypto from "crypto";
import fs from "fs";
import path from "path";
import { Request, Router } from "express";
import multer from "multer";
import { authFromToken } from "../../graphql/context";
import { Types } from "mongoose";
import { StaffUser, User } from "../users/model";
import { AVATAR_UPLOAD_PREFIX, removeAvatarFile } from "../users/avatar";
import { RECEIPT_UPLOAD_PREFIX } from "../expenses/model";
import { Order } from "../orders/model";
import { Competitor, COMPETITOR_UPLOAD_PREFIX, MAX_SOURCES_PER_COMPETITOR } from "../competitors/model";
import { MenuItem } from "../menu/model";
import {
  CustomerPhoto,
  MAX_PENDING_PHOTOS,
  MAX_PENDING_STAFF_PHOTOS,
  PHOTO_CONSENT_VERSION,
  PHOTO_ORDER_MAX_AGE_DAYS,
  PHOTO_UPLOAD_PREFIX,
  PHOTOS_PER_ORDER_ITEM,
  removePhotoFile,
} from "../photos/model";
import { enqueueVideo, MAX_VIDEO_SECONDS, probeVideo, VIDEO_MAX_FILE_SIZE, VIDEO_MIME_TYPES } from "../photos/video";
import { replaceWithWebp } from "./webp";
import {
  MAX_SUPPLIER_FILES,
  removeSupplierFile,
  Supplier,
  SUPPLIER_FILE_DIR,
  SUPPLIER_FILE_MAX_SIZE,
  SUPPLIER_FILE_TYPES,
} from "../suppliers/model";

export const UPLOAD_DIR = path.join(__dirname, "../../../uploads");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const AVATAR_DIR = path.join(UPLOAD_DIR, "avatars");
fs.mkdirSync(AVATAR_DIR, { recursive: true });
const RECEIPT_DIR = path.join(UPLOAD_DIR, "receipts");
fs.mkdirSync(RECEIPT_DIR, { recursive: true });
export const PHOTO_DIR = path.join(UPLOAD_DIR, "photos");
fs.mkdirSync(PHOTO_DIR, { recursive: true });
// Videos tal cual llegan, mientras se convierten (ver photos/video.ts). No se sirven: el nombre no
// se publica y se borran al acabar.
const VIDEO_RAW_DIR = path.join(PHOTO_DIR, "raw");
fs.mkdirSync(VIDEO_RAW_DIR, { recursive: true });

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "image/gif": ".gif",
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_EXTENSIONS[file.mimetype] ?? path.extname(file.originalname) ?? "";
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_EXTENSIONS[file.mimetype]) {
      cb(new Error("Formato de imagen no soportado (usa JPG, PNG, WEBP o GIF)"));
      return;
    }
    cb(null, true);
  },
});

export const uploadsRouter = Router();

/**
 * Sesion de la peticion con las mismas comprobaciones que GraphQL (cuenta activa, rol actual de la
 * base de datos, sesiones cerradas al cambiar la contraseña): no basta con que el token sea valido.
 */
function sessionOf(req: Request) {
  const authHeader = req.headers.authorization;
  return authFromToken(authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null);
}

/** Solo personal con rol "gestion" puede subir imagenes (misma regla que editar la carta). */
uploadsRouter.post("/", async (req, res) => {
  const { staff } = await sessionOf(req);
  if (staff?.role !== "gestion") {
    res.status(401).json({ error: "No autorizado" });
    return;
  }

  upload.single("file")(req, res, (err: unknown) => {
    if (err) {
      const message = err instanceof Error ? err.message : "No se pudo subir el archivo";
      res.status(400).json({ error: message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    res.json({ url: `/uploads/${req.file.filename}` });
  });
});

/**
 * Avatares: la web ya los recorta a un cuadrado pequeño y los vuelve a codificar en el navegador
 * (lo que ademas quita los metadatos EXIF, como la ubicacion de la foto), asi que aqui el limite
 * es bajo. Sin GIF: un avatar animado no aporta y pesa.
 */
const AVATAR_MAX_FILE_SIZE = 1024 * 1024;
const AVATAR_MIME_EXTENSIONS: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};

const avatarUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, AVATAR_DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${AVATAR_MIME_EXTENSIONS[file.mimetype]}`),
  }),
  limits: { fileSize: AVATAR_MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!AVATAR_MIME_EXTENSIONS[file.mimetype]) {
      cb(new Error("Formato de imagen no soportado (usa JPG, PNG o WEBP)"));
      return;
    }
    cb(null, true);
  },
});

/**
 * Cualquier cliente o miembro del personal con sesion sube su propia foto de avatar. La guarda
 * directamente en su cuenta (y borra la anterior): asi nadie puede apuntar su avatar a la foto
 * de otro, cosa que pasaria si la ruta se mandara despues por GraphQL. Gestion puede ademas
 * subirla para otro miembro del personal con ?staffId=<id>.
 */
uploadsRouter.post("/avatar", async (req, res) => {
  const { staff, customerId } = await sessionOf(req);
  if (!staff && !customerId) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  // Cuenta compartida con alguien elegido (sin contraseña): no toca avatares del personal, ni el
  // propio. Para eso se entra con la cuenta de cada cual.
  if (staff && staff.id !== staff.accountId) {
    res.status(403).json({ error: "Para cambiar avatares del personal entra con tu propia cuenta" });
    return;
  }
  const targetStaffId = typeof req.query.staffId === "string" ? req.query.staffId : null;
  if (targetStaffId && (staff?.role !== "gestion" || !Types.ObjectId.isValid(targetStaffId))) {
    res.status(403).json({ error: "Solo gestion puede cambiar el avatar de otra persona" });
    return;
  }

  avatarUpload.single("file")(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      const message = tooBig
        ? "La imagen es demasiado grande (maximo 1 MB)"
        : err instanceof Error
          ? err.message
          : "No se pudo subir el archivo";
      res.status(400).json({ error: message });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }

    const avatar = `${AVATAR_UPLOAD_PREFIX}${req.file.filename}`;
    try {
      // Devuelve el documento anterior: hace falta su avatar para borrar la foto vieja.
      const previous =
        staff
          ? await StaffUser.findByIdAndUpdate(targetStaffId ?? staff.accountId, { avatar }).lean()
          : await User.findOneAndUpdate({ _id: customerId, deletedAt: { $exists: false } }, { avatar }).lean();
      if (!previous) {
        await removeAvatarFile(avatar, UPLOAD_DIR);
        res.status(401).json({ error: "No autorizado" });
        return;
      }
      await removeAvatarFile(previous.avatar, UPLOAD_DIR);
      res.json({ avatar });
    } catch {
      await removeAvatarFile(avatar, UPLOAD_DIR);
      res.status(500).json({ error: "No se pudo guardar el avatar" });
    }
  });
});

/**
 * Foto del recibo de un gasto: cualquier miembro del personal (barra tambien registra gastos).
 * La web ya la reescala y la vuelve a codificar (quita los EXIF); aqui solo se limita tipo y tamaño.
 * Devuelve la ruta, que createExpense/updateExpense guardan en el gasto.
 */
const RECEIPT_MAX_FILE_SIZE = 2 * 1024 * 1024;
const receiptUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, RECEIPT_DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${AVATAR_MIME_EXTENSIONS[file.mimetype]}`),
  }),
  limits: { fileSize: RECEIPT_MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!AVATAR_MIME_EXTENSIONS[file.mimetype]) {
      cb(new Error("Formato de imagen no soportado (usa JPG, PNG o WEBP)"));
      return;
    }
    cb(null, true);
  },
});

uploadsRouter.post("/receipt", async (req, res) => {
  const { staff } = await sessionOf(req);
  // Los recibos son de los gastos, que van en el cierre de caja: solo gestion.
  if (staff?.role !== "gestion") {
    res.status(401).json({ error: "No autorizado" });
    return;
  }

  receiptUpload.single("file")(req, res, (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({ error: tooBig ? "La foto es demasiado grande (maximo 2 MB)" : err instanceof Error ? err.message : "No se pudo subir la foto" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    res.json({ url: `${RECEIPT_UPLOAD_PREFIX}${req.file.filename}` });
  });
});

/**
 * Foto de un cliente de un producto de su pedido (ver modules/photos). Como /avatar, el propio
 * endpoint crea el registro (pendiente de moderar): asi nadie puede asociar a un pedido el
 * archivo de otro. La web ya la reescala a 1600 px y la vuelve a codificar, lo que quita el EXIF
 * (ubicacion GPS...); aqui se guarda en WebP, sin conservar el JPEG. Campos: orderId, menuItemId y
 * consent=true (autoriza publicarla).
 */
const PHOTO_MAX_FILE_SIZE = 2 * 1024 * 1024;
const photoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, PHOTO_DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${AVATAR_MIME_EXTENSIONS[file.mimetype]}`),
  }),
  limits: { fileSize: PHOTO_MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!AVATAR_MIME_EXTENSIONS[file.mimetype]) {
      cb(new Error("Formato de imagen no soportado (usa JPG, PNG o WEBP)"));
      return;
    }
    cb(null, true);
  },
});

/** Por que no se puede enviar esa foto (o null): pedido suyo, entregado y reciente, con ese producto. */
async function photoProblem(customerId: string, orderId: unknown, menuItemId: unknown, consent: unknown) {
  if (consent !== "true") return "Para enviar la foto tienes que autorizar que la publiquemos";
  if (typeof orderId !== "string" || !Types.ObjectId.isValid(orderId)) return "Pedido no valido";
  if (typeof menuItemId !== "string" || !Types.ObjectId.isValid(menuItemId)) return "Producto no valido";
  const order = await Order.findOne({ _id: orderId, customerId }).select("status deliveredAt updatedAt items").lean();
  if (!order) return "Pedido no encontrado";
  if (order.status !== "ENTREGADO") return "Solo se pueden enviar fotos de pedidos entregados";
  const deliveredAt = order.deliveredAt ?? order.updatedAt;
  if (Date.now() - new Date(deliveredAt).getTime() > PHOTO_ORDER_MAX_AGE_DAYS * 24 * 60 * 60 * 1000) {
    return `Solo se pueden enviar fotos de pedidos de los ultimos ${PHOTO_ORDER_MAX_AGE_DAYS} dias`;
  }
  const line = order.items.find((i) => i.menuItemId.toString() === menuItemId);
  if (!line) return "Ese producto no estaba en el pedido";
  const [sameItem, pending] = await Promise.all([
    CustomerPhoto.countDocuments({ customerId, orderId, menuItemId }),
    CustomerPhoto.countDocuments({ customerId, status: "PENDIENTE" }),
  ]);
  if (sameItem >= PHOTOS_PER_ORDER_ITEM) return `Ya enviaste ${PHOTOS_PER_ORDER_ITEM} fotos de este producto en este pedido`;
  if (pending >= MAX_PENDING_PHOTOS) return `Tienes ${MAX_PENDING_PHOTOS} fotos pendientes de revisar: espera a que las revisemos`;
  return { menuItemName: line.name };
}

uploadsRouter.post("/photo", async (req, res) => {
  const { customerId } = await sessionOf(req);
  if (!customerId) {
    res.status(401).json({ error: "Inicia sesion para enviar fotos" });
    return;
  }

  photoUpload.single("file")(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({ error: tooBig ? "La foto es demasiado grande (maximo 2 MB)" : err instanceof Error ? err.message : "No se pudo subir la foto" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    let url = `${PHOTO_UPLOAD_PREFIX}${req.file.filename}`;
    try {
      const active = await User.exists({ _id: customerId, deletedAt: { $exists: false } });
      const check = active ? await photoProblem(customerId, req.body?.orderId, req.body?.menuItemId, req.body?.consent) : "No autorizado";
      if (typeof check === "string") {
        await removePhotoFile(url, UPLOAD_DIR);
        res.status(active ? 400 : 401).json({ error: check });
        return;
      }
      try {
        url = `${PHOTO_UPLOAD_PREFIX}${path.basename(await replaceWithWebp(req.file.path))}`;
      } catch {
        await removePhotoFile(url, UPLOAD_DIR);
        res.status(400).json({ error: "No se pudo leer la foto: prueba con otra" });
        return;
      }
      const photo = await CustomerPhoto.create({
        customerId,
        orderId: req.body.orderId,
        menuItemId: req.body.menuItemId,
        menuItemName: check.menuItemName,
        url,
        consentAt: new Date(),
        consentVersion: PHOTO_CONSENT_VERSION,
      });
      res.json({ id: photo._id.toString(), url, status: photo.status });
    } catch {
      await removePhotoFile(url, UPLOAD_DIR);
      res.status(500).json({ error: "No se pudo guardar la foto" });
    }
  });
});

/**
 * Foto de un producto hecha por alguien del personal, para sustituir las generadas con IA. Como
 * /photo, entra pendiente en la moderacion (gestion decide si la publica o la usa como principal),
 * a nombre de la persona de la sesion (en una cuenta compartida, la elegida). Barra y gestion.
 * Campo: menuItemId. La web ya la reescala y le quita el EXIF.
 */
uploadsRouter.post("/staff-photo", async (req, res) => {
  const { staff } = await sessionOf(req);
  if (!staff) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }

  photoUpload.single("file")(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({ error: tooBig ? "La foto es demasiado grande (maximo 2 MB)" : err instanceof Error ? err.message : "No se pudo subir la foto" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    const url = `${PHOTO_UPLOAD_PREFIX}${req.file.filename}`;
    const reject = async (status: number, error: string) => {
      await removePhotoFile(url, UPLOAD_DIR);
      res.status(status).json({ error });
    };
    try {
      const menuItemId = req.body?.menuItemId;
      if (typeof menuItemId !== "string" || !Types.ObjectId.isValid(menuItemId)) return reject(400, "Producto no valido");
      const item = await MenuItem.findById(menuItemId).select("name").lean();
      if (!item) return reject(404, "Ese producto ya no está en la carta");
      if ((await CustomerPhoto.countDocuments({ staffId: staff.id, status: "PENDIENTE" })) >= MAX_PENDING_STAFF_PHOTOS) {
        return reject(400, `Tienes ${MAX_PENDING_STAFF_PHOTOS} fotos sin revisar: espera a que gestión las revise`);
      }
      const photo = await CustomerPhoto.create({
        staffId: staff.id,
        menuItemId,
        menuItemName: item.name,
        url,
        // Trabajo del propio local: no hace falta la autorizacion de publicacion de los clientes.
        consentAt: new Date(),
        consentVersion: "personal",
      });
      res.json({ id: photo._id.toString(), url, status: photo.status });
    } catch {
      await reject(500, "No se pudo guardar la foto");
    }
  });
});

/**
 * Video de un producto hecho por alguien del personal (como /staff-photo). Se guarda tal cual y se
 * convierte aparte (ver photos/video.ts): la respuesta llega antes de que este listo, con
 * processing: true. Hasta entonces no sale en la moderacion. Campo: menuItemId.
 */
const videoUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, VIDEO_RAW_DIR),
    filename: (_req, _file, cb) => cb(null, crypto.randomUUID()),
  }),
  limits: { fileSize: VIDEO_MAX_FILE_SIZE, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!VIDEO_MIME_TYPES.includes(file.mimetype)) {
      cb(new Error("Formato de vídeo no soportado (usa MP4, MOV o WEBM)"));
      return;
    }
    cb(null, true);
  },
});

uploadsRouter.post("/staff-video", async (req, res) => {
  const { staff } = await sessionOf(req);
  if (!staff) {
    res.status(401).json({ error: "No autorizado" });
    return;
  }

  videoUpload.single("file")(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({
        error: tooBig ? `El vídeo es demasiado grande (máximo ${VIDEO_MAX_FILE_SIZE / 1024 / 1024} MB)` : err instanceof Error ? err.message : "No se pudo subir el vídeo",
      });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    const raw = req.file.path;
    const reject = async (status: number, error: string) => {
      await fs.promises.unlink(raw).catch(() => {});
      res.status(status).json({ error });
    };
    try {
      const menuItemId = req.body?.menuItemId;
      if (typeof menuItemId !== "string" || !Types.ObjectId.isValid(menuItemId)) return reject(400, "Producto no valido");
      const item = await MenuItem.findById(menuItemId).select("name").lean();
      if (!item) return reject(404, "Ese producto ya no está en la carta");
      if ((await CustomerPhoto.countDocuments({ staffId: staff.id, status: "PENDIENTE" })) >= MAX_PENDING_STAFF_PHOTOS) {
        return reject(400, `Tienes ${MAX_PENDING_STAFF_PHOTOS} fotos y vídeos sin revisar: espera a que gestión los revise`);
      }
      const info = await probeVideo(raw);
      if (!info) return reject(400, "No se pudo leer el vídeo: prueba con otro");
      if (info.duration > MAX_VIDEO_SECONDS + 1) return reject(400, `El vídeo dura demasiado (máximo ${MAX_VIDEO_SECONDS} segundos)`);
      const photo = await CustomerPhoto.create({
        staffId: staff.id,
        menuItemId,
        menuItemName: item.name,
        mediaType: "VIDEO",
        processing: true,
        consentAt: new Date(),
        consentVersion: "personal",
      });
      enqueueVideo(photo._id.toString(), raw, PHOTO_DIR);
      res.json({ id: photo._id.toString(), status: photo.status, processing: true });
    } catch {
      await reject(500, "No se pudo guardar el vídeo");
    }
  });
});

/**
 * Menu de una cafeteria de la competencia (ver modules/competitors): PDF o foto de la carta. Solo
 * gestion. Como /avatar, el propio endpoint lo añade a la cafeteria (?competitorId=<id>) y devuelve
 * su id de fuente. La web reescala las fotos antes de subirlas; los PDF van tal cual.
 */
const COMPETITOR_DIR = path.join(UPLOAD_DIR, "competitors");
fs.mkdirSync(COMPETITOR_DIR, { recursive: true });
const COMPETITOR_MAX_FILE_SIZE = 15 * 1024 * 1024;
const COMPETITOR_MIME_EXTENSIONS: Record<string, string> = {
  "application/pdf": ".pdf",
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
};
const competitorUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, COMPETITOR_DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${COMPETITOR_MIME_EXTENSIONS[file.mimetype]}`),
  }),
  limits: { fileSize: COMPETITOR_MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!COMPETITOR_MIME_EXTENSIONS[file.mimetype]) {
      cb(new Error("Formato no soportado (usa PDF, JPG, PNG o WEBP)"));
      return;
    }
    cb(null, true);
  },
});

uploadsRouter.post("/competitor-menu", async (req, res) => {
  const { staff } = await sessionOf(req);
  if (staff?.role !== "gestion") {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const competitorId = String(req.query.competitorId ?? "");
  if (!Types.ObjectId.isValid(competitorId) || !(await Competitor.exists({ _id: competitorId }))) {
    res.status(404).json({ error: "Cafetería no encontrada" });
    return;
  }

  competitorUpload.single("file")(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({ error: tooBig ? "El archivo es demasiado grande (máximo 15 MB)" : err instanceof Error ? err.message : "No se pudo subir el archivo" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    const filePath = `${COMPETITOR_UPLOAD_PREFIX}${req.file.filename}`;
    const updated = await Competitor.findOneAndUpdate(
      { _id: competitorId, [`sources.${MAX_SOURCES_PER_COMPETITOR - 1}`]: { $exists: false } },
      {
        $push: { sources: { kind: "file", filePath, fileName: Buffer.from(req.file.originalname, "latin1").toString("utf8").slice(0, 200), mimeType: req.file.mimetype } },
        $set: { updatedAt: new Date() },
      },
      { new: true }
    );
    if (!updated) {
      fs.rm(req.file.path, { force: true }, () => undefined);
      res.status(400).json({ error: `Como mucho ${MAX_SOURCES_PER_COMPETITOR} fuentes por cafetería` });
      return;
    }
    res.json({ ok: true });
  });
});

/**
 * Archivos de un proveedor (ver modules/suppliers): listas de precios en PDF, hojas de calculo,
 * catalogos, fotos... Solo gestion, en una carpeta que no se sirve como estatico. Como
 * /competitor-menu, el propio endpoint lo añade al proveedor (?supplierId=<id>).
 */
/** Nombre original del archivo: multer lo da en latin1. */
function originalName(file: Express.Multer.File) {
  return Buffer.from(file.originalname, "latin1").toString("utf8").replace(/[\u0000-\u001f/\\]/g, "_").slice(0, 200);
}

const supplierUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, SUPPLIER_FILE_DIR),
    filename: (_req, file, cb) => cb(null, `${crypto.randomUUID()}${path.extname(originalName(file)).toLowerCase()}`),
  }),
  limits: { fileSize: SUPPLIER_FILE_MAX_SIZE },
  fileFilter: (_req, file, cb) => {
    if (!SUPPLIER_FILE_TYPES[path.extname(originalName(file)).toLowerCase()]) {
      cb(new Error("Formato no soportado (usa PDF, Excel, CSV, Word, texto o una foto)"));
      return;
    }
    cb(null, true);
  },
});

uploadsRouter.post("/supplier-file", async (req, res) => {
  const { staff } = await sessionOf(req);
  if (staff?.role !== "gestion") {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const supplierId = String(req.query.supplierId ?? "");
  if (!Types.ObjectId.isValid(supplierId) || !(await Supplier.exists({ _id: supplierId }))) {
    res.status(404).json({ error: "Proveedor no encontrado" });
    return;
  }

  supplierUpload.single("file")(req, res, async (err: unknown) => {
    if (err) {
      const tooBig = err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE";
      res.status(400).json({ error: tooBig ? "El archivo es demasiado grande (máximo 20 MB)" : err instanceof Error ? err.message : "No se pudo subir el archivo" });
      return;
    }
    if (!req.file) {
      res.status(400).json({ error: "No se envio ningun archivo" });
      return;
    }
    const fileName = originalName(req.file);
    const ext = path.extname(req.file.filename);
    const member = await StaffUser.findById(staff.id).select("name").lean();
    const updated = await Supplier.findOneAndUpdate(
      { _id: supplierId, [`files.${MAX_SUPPLIER_FILES - 1}`]: { $exists: false } },
      {
        $push: {
          files: {
            storedName: req.file.filename,
            fileName,
            mimeType: SUPPLIER_FILE_TYPES[ext]!,
            size: req.file.size,
            uploadedAt: new Date(),
            uploadedByName: member?.name,
          },
        },
      },
      { new: true }
    );
    if (!updated) {
      removeSupplierFile(req.file.filename);
      res.status(400).json({ error: `Como mucho ${MAX_SUPPLIER_FILES} archivos por proveedor` });
      return;
    }
    res.json({ ok: true });
  });
});

/**
 * Descarga de un archivo de proveedor (solo gestion). La web lo pide con su sesion (cabecera
 * Authorization) y lo abre o lo guarda desde el navegador. Se sirve con el tipo de la tabla (no el
 * que declaro el navegador al subirlo), como adjunto y en un sandbox: nada de lo que traiga se
 * ejecuta en el dominio de la web.
 */
uploadsRouter.get("/supplier-file/:supplierId/:fileId", async (req, res) => {
  const { staff } = await sessionOf(req);
  if (staff?.role !== "gestion") {
    res.status(401).json({ error: "No autorizado" });
    return;
  }
  const { supplierId, fileId } = req.params;
  if (!Types.ObjectId.isValid(supplierId) || !Types.ObjectId.isValid(fileId)) {
    res.status(404).json({ error: "Archivo no encontrado" });
    return;
  }
  const supplier = await Supplier.findOne({ _id: supplierId, "files._id": fileId }, { "files.$": 1 }).lean();
  const file = supplier?.files?.[0];
  if (!file) {
    res.status(404).json({ error: "Archivo no encontrado" });
    return;
  }
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "private, no-store");
  // Despues de attachment, que tambien pone un tipo (por la extension del nombre).
  res.attachment(file.fileName);
  res.type(SUPPLIER_FILE_TYPES[path.extname(file.storedName)] ?? "application/octet-stream");
  res.sendFile(path.basename(file.storedName), { root: SUPPLIER_FILE_DIR }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: "Archivo no encontrado" });
  });
});
