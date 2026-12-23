import { Schema, model, Types } from "mongoose";

/**
 * Cuenta de Instagram del local conectada para publicar (una sola: key "main"). La conecta gestion
 * con su Facebook (inicio de sesion con Facebook para empresas, configuracion «Publicar en
 * Instagram» de la app de Meta). El token se guarda cifrado (ver crypto.ts): no sale nunca por la API.
 */
export interface InstagramConnectionDoc {
  key: "main";
  igUserId: string;
  username: string;
  tokenCipher: string;
  /** null: no caduca. */
  expiresAt: Date | null;
  /** Meta rechazo el token (caducado, permiso retirado...): hay que volver a conectar. */
  invalid: boolean;
  /** Permisos que dio quien conecto (p. ej. instagram_manage_comments para el primer comentario). */
  scopes: string[];
  connectedByStaffId: Types.ObjectId;
  connectedAt: Date;
}

const connectionSchema = new Schema<InstagramConnectionDoc>({
  key: { type: String, enum: ["main"], required: true, unique: true },
  igUserId: { type: String, required: true },
  username: { type: String, required: true },
  tokenCipher: { type: String, required: true },
  expiresAt: { type: Date, default: null },
  invalid: { type: Boolean, default: false },
  scopes: { type: [String], default: [] },
  connectedByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser", required: true },
  connectedAt: { type: Date, required: true },
});

export const InstagramConnection = model<InstagramConnectionDoc>("InstagramConnection", connectionSchema);

/**
 * Ajustes que no dependen de la conexion (sobreviven a desconectar): la ubicacion del local, que en
 * Instagram es una pagina de Facebook con direccion (location_id).
 */
export interface InstagramSettingsDoc {
  key: "main";
  locationId?: string;
  locationName?: string;
}

const settingsSchema = new Schema<InstagramSettingsDoc>({
  key: { type: String, enum: ["main"], required: true, unique: true },
  locationId: { type: String },
  locationName: { type: String },
});

export const InstagramSettings = model<InstagramSettingsDoc>("InstagramSettings", settingsSchema);

/** Ultima publicacion de la cuenta, para la portada (ver latest.ts). Una sola: key "main". */
export interface InstagramLatestDoc {
  key: "main";
  /** Cuenta de la que es: si se conecta otra, deja de valer. */
  igUserId: string;
  igMediaId: string;
  caption: string;
  permalink: string;
  isVideo: boolean;
  /** Copia de la imagen en /uploads/instagram-feed/. */
  imageUrl: string;
  /** Copia de la foto de perfil, y de que archivo de Meta salio (para no bajarla cada vez). */
  avatarUrl?: string | null;
  avatarSource?: string | null;
  publishedAt: Date;
  /** Ultima vez que se pudo leer la cuenta. */
  fetchedAt: Date;
}

const latestSchema = new Schema<InstagramLatestDoc>({
  key: { type: String, enum: ["main"], required: true, unique: true },
  igUserId: { type: String, required: true },
  igMediaId: { type: String, required: true },
  caption: { type: String, default: "" },
  permalink: { type: String, required: true },
  isVideo: { type: Boolean, default: false },
  imageUrl: { type: String, required: true },
  avatarUrl: { type: String, default: null },
  avatarSource: { type: String, default: null },
  publishedAt: { type: Date, required: true },
  fetchedAt: { type: Date, required: true },
});

export const InstagramLatest = model<InstagramLatestDoc>("InstagramLatest", latestSchema);

export type InstagramPostKind = "FEED" | "STORY";
export type InstagramPostStatus = "PUBLICANDO" | "PUBLICADA" | "ERROR";

/** Una publicacion hecha (o intentada) desde «Redes sociales». */
export interface InstagramPostDoc {
  staffId: Types.ObjectId;
  /** Fotos y videos del personal (CustomerPhoto), en el orden del carrusel. */
  photoIds: Types.ObjectId[];
  /** FEED: foto, Reel o carrusel; STORY: una historia (sin texto, ubicacion ni comentario). */
  kind: InstagramPostKind;
  caption: string;
  /** Comentario que se deja justo despues de publicar (p. ej. con los hashtags). */
  firstComment?: string;
  /** El comentario no se pudo dejar (la publicacion si salio). */
  commentError?: string;
  /** Lleva la ubicacion del local (la de InstagramSettings en ese momento). */
  locationId?: string;
  /** Reel: milisegundo del video que hace de portada. */
  coverOffsetMs?: number;
  status: InstagramPostStatus;
  error?: string;
  igMediaId?: string;
  permalink?: string;
  /** Copias JPEG recortadas que se dieron a Instagram; se borran al acabar. */
  tempFiles: string[];
  createdAt: Date;
  finishedAt?: Date;
}

const postSchema = new Schema<InstagramPostDoc>({
  staffId: { type: Schema.Types.ObjectId, ref: "StaffUser", required: true },
  photoIds: [{ type: Schema.Types.ObjectId, ref: "CustomerPhoto" }],
  kind: { type: String, enum: ["FEED", "STORY"], default: "FEED" },
  caption: { type: String, default: "" },
  firstComment: { type: String },
  commentError: { type: String },
  locationId: { type: String },
  coverOffsetMs: { type: Number },
  status: { type: String, enum: ["PUBLICANDO", "PUBLICADA", "ERROR"], default: "PUBLICANDO" },
  error: { type: String },
  igMediaId: { type: String },
  permalink: { type: String },
  tempFiles: { type: [String], default: [] },
  createdAt: { type: Date, default: () => new Date(), index: true },
  finishedAt: { type: Date },
});

export const InstagramPost = model<InstagramPostDoc>("InstagramPost", postSchema);

/** Limites de Instagram: 2.200 caracteres, 30 hashtags, 10 elementos por carrusel. */
export const CAPTION_MAX = 2200;
export const HASHTAGS_MAX = 30;
export const CAROUSEL_MAX = 10;
/** Instagram admite 100 publicaciones por API cada 24 h; aqui bastante menos, por si acaso. */
export const POSTS_PER_DAY = 25;
