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
  connectedByStaffId: { type: Schema.Types.ObjectId, ref: "StaffUser", required: true },
  connectedAt: { type: Date, required: true },
});

export const InstagramConnection = model<InstagramConnectionDoc>("InstagramConnection", connectionSchema);

export type InstagramPostStatus = "PUBLICANDO" | "PUBLICADA" | "ERROR";

/** Una publicacion hecha (o intentada) desde «Redes sociales». */
export interface InstagramPostDoc {
  staffId: Types.ObjectId;
  /** Fotos y videos del personal (CustomerPhoto), en el orden del carrusel. */
  photoIds: Types.ObjectId[];
  caption: string;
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
  caption: { type: String, default: "" },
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
