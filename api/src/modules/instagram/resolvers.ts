import crypto from "crypto";
import { GraphQLError } from "graphql";
import { Types } from "mongoose";
import { redisClient } from "../../config/redis";
import { GraphQLContext, requireOwnStaffSession, requireSocialMedia } from "../../graphql/context";
import { CustomerPhoto } from "../photos/model";
import { StaffUser } from "../users/model";
import { encryptToken } from "./crypto";
import { decryptToken } from "./crypto";
import { exchangeCode, GraphError, igUsername, inspectToken, loginDialogUrl, metaConfigured, pageInfo } from "./graph";
import {
  CAPTION_MAX,
  CAROUSEL_MAX,
  HASHTAGS_MAX,
  InstagramConnection,
  InstagramPost,
  InstagramPostDoc,
  InstagramPostKind,
  InstagramSettings,
  POSTS_PER_DAY,
} from "./model";
import { latestPostForHome, refreshLatestPost } from "./latest";
import { enqueuePublish } from "./publish";

const STATE_TTL = 600;
const stateKey = (state: string) => `ig-oauth-state:${state}`;

function bad(message: string, code = "BAD_USER_INPUT") {
  return new GraphQLError(message, { extensions: { code } });
}

const COMMENT_SCOPE = "instagram_manage_comments";

async function status() {
  const [conn, settings] = await Promise.all([
    InstagramConnection.findOne({ key: "main" }).lean(),
    InstagramSettings.findOne({ key: "main" }).lean(),
  ]);
  return {
    configured: metaConfigured(),
    connected: !!conn,
    username: conn?.username ?? null,
    expiresAt: conn?.expiresAt?.toISOString() ?? null,
    needsReconnect: !!conn && (conn.invalid || (!!conn.expiresAt && conn.expiresAt <= new Date())),
    canComment: !!conn?.scopes?.includes(COMMENT_SCOPE),
    locationName: settings?.locationId ? settings.locationName ?? null : null,
    locationId: settings?.locationId ?? null,
  };
}

function hashtagCount(text: string) {
  return (text.match(/#[^\s#]+/g) ?? []).length;
}

/**
 * Pagina de Facebook a partir de lo que pega gestion: el id, o un enlace con el id (profile.php?id=,
 * /people/nombre/123, nombre-123) o con el nombre de usuario de la pagina (se pregunta a Meta).
 */
function pageRef(raw: string) {
  const text = raw.trim();
  if (/^\d{5,25}$/.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (!/(^|\.)facebook\.com$/i.test(url.hostname)) return null;
  const id = url.searchParams.get("id");
  if (id && /^\d{5,25}$/.test(id)) return id;
  const parts = url.pathname.split("/").filter(Boolean);
  const numeric = [...parts].reverse().map((p) => p.match(/(\d{5,25})$/)?.[1]).find(Boolean);
  if (numeric) return numeric;
  const vanity = parts[0] === "pages" ? null : parts[0];
  return vanity && /^[\w.-]{3,80}$/.test(vanity) ? vanity : null;
}

type PostLean = InstagramPostDoc & { _id: Types.ObjectId };

async function toItems(posts: PostLean[]) {
  const photoIds = posts.flatMap((p) => p.photoIds);
  const staffIds = [...new Set(posts.map((p) => p.staffId.toString()))];
  const [photos, staff] = await Promise.all([
    CustomerPhoto.find({ _id: { $in: photoIds } }).select("url posterUrl mediaType").lean(),
    StaffUser.find({ _id: { $in: staffIds } }).select("name").lean(),
  ]);
  const thumb = new Map(photos.map((p) => [p._id.toString(), p.mediaType === "VIDEO" ? p.posterUrl : p.url]));
  const names = new Map(staff.map((s) => [s._id.toString(), s.name]));
  return posts.map((p) => ({
    id: p._id.toString(),
    kind: p.kind ?? "FEED",
    caption: p.caption,
    firstComment: p.firstComment ?? null,
    commentError: p.commentError ?? null,
    withLocation: !!p.locationId,
    status: p.status,
    error: p.error ?? null,
    permalink: p.permalink ?? null,
    thumbnails: p.photoIds.map((id) => thumb.get(id.toString())).filter((u): u is string => !!u),
    staffName: names.get(p.staffId.toString()) ?? null,
    createdAt: p.createdAt.toISOString(),
  }));
}

export const instagramResolvers = {
  Query: {
    latestInstagramPost: () => latestPostForHome(),
    instagramStatus: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireSocialMedia(ctx);
      return status();
    },
    instagramMediaOptions: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireSocialMedia(ctx);
      // Solo del personal: los clientes autorizaron su foto para la carta, no para Instagram.
      const photos = await CustomerPhoto.find({ staffId: { $exists: true }, status: "APROBADA", url: { $exists: true }, processing: { $ne: true } })
        .sort({ createdAt: -1 })
        .limit(60)
        .select("mediaType url posterUrl menuItemName createdAt")
        .lean();
      return photos.map((p) => ({
        id: p._id.toString(),
        mediaType: p.mediaType ?? "FOTO",
        url: p.url,
        posterUrl: p.posterUrl ?? null,
        menuItemName: p.menuItemName,
        createdAt: p.createdAt.toISOString(),
      }));
    },
    instagramPosts: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireSocialMedia(ctx);
      const posts = await InstagramPost.find().sort({ createdAt: -1 }).limit(20).lean<PostLean[]>();
      return toItems(posts);
    },
  },
  Mutation: {
    instagramConnectUrl: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const staff = requireOwnStaffSession(ctx, ["gestion"]);
      if (!metaConfigured()) throw bad("Falta configurar la app de Meta en el servidor", "FAILED_PRECONDITION");
      const state = crypto.randomBytes(24).toString("base64url");
      await redisClient.set(stateKey(state), staff.id, "EX", STATE_TTL);
      return loginDialogUrl(state);
    },
    connectInstagram: async (_: unknown, args: { code: string; state: string }, ctx: GraphQLContext) => {
      const staff = requireOwnStaffSession(ctx, ["gestion"]);
      if (!metaConfigured()) throw bad("Falta configurar la app de Meta en el servidor", "FAILED_PRECONDITION");
      // El state solo vale una vez y para quien empezo la conexion (evita que nos cuelen otra cuenta).
      const owner = await redisClient.getdel(stateKey(args.state));
      if (!owner || owner !== staff.id) throw bad("El enlace de conexión caducó: vuelve a pulsar «Conectar Instagram»");
      try {
        const token = await exchangeCode(args.code);
        const { accounts, scopes, expiresAt } = await inspectToken(token);
        if (accounts.length === 0) throw new GraphError("No elegiste ninguna cuenta de Instagram: vuelve a conectar y marca la del local");
        if (accounts.length > 1) throw new GraphError("Elige solo la cuenta de Instagram del local al conectar");
        const igUserId = accounts[0];
        const username = await igUsername(igUserId, token);
        await InstagramConnection.findOneAndUpdate(
          { key: "main" },
          {
            $set: {
              igUserId,
              username,
              tokenCipher: encryptToken(token),
              expiresAt,
              scopes,
              invalid: false,
              connectedByStaffId: new Types.ObjectId(staff.id),
              connectedAt: new Date(),
            },
          },
          { upsert: true }
        );
      } catch (err) {
        if (err instanceof GraphError) throw bad(err.message);
        throw err;
      }
      void refreshLatestPost();
      return status();
    },
    disconnectInstagram: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      await InstagramConnection.deleteOne({ key: "main" });
      return status();
    },
    setInstagramLocation: async (_: unknown, args: { page?: string | null; name?: string | null }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      const raw = args.page?.trim() ?? "";
      if (!raw) {
        await InstagramSettings.updateOne({ key: "main" }, { $unset: { locationId: 1, locationName: 1 } });
        return status();
      }
      const ref = pageRef(raw);
      if (!ref) throw bad("Pega el enlace de la página de Facebook del local o su número de identificador");
      const conn = await InstagramConnection.findOne({ key: "main" }).lean();
      const token = conn ? decryptToken(conn.tokenCipher) : null;
      const info = token ? await pageInfo(ref, token) : null;
      const id = info?.id ?? (/^\d+$/.test(ref) ? ref : null);
      if (!id) throw bad("Meta no deja leer esa página por su nombre: pega su número de identificador");
      const name = info?.name ?? args.name?.trim()?.slice(0, 100) ?? null;
      await InstagramSettings.updateOne({ key: "main" }, { $set: { locationId: id, locationName: name || `Página ${id}` } }, { upsert: true });
      return status();
    },
    publishToInstagram: async (
      _: unknown,
      { input }: { input: { photoIds: string[]; kind: InstagramPostKind; caption?: string | null; firstComment?: string | null; withLocation?: boolean | null; coverOffsetMs?: number | null } },
      ctx: GraphQLContext
    ) => {
      const staff = requireSocialMedia(ctx);
      const story = input.kind === "STORY";
      const ids = [...new Set(input.photoIds)];
      if (ids.length === 0) throw bad("Elige al menos una foto o un vídeo");
      if (story && ids.length > 1) throw bad("Una historia lleva una sola foto o un solo vídeo");
      if (ids.length > CAROUSEL_MAX) throw bad(`Como mucho ${CAROUSEL_MAX} fotos o vídeos por publicación`);
      if (!ids.every((id) => Types.ObjectId.isValid(id))) throw bad("Foto no válida");
      // Las historias no llevan texto, ubicacion ni comentario: se ignoran si llegan.
      const caption = story ? "" : (input.caption ?? "").trim();
      const firstComment = story ? "" : (input.firstComment ?? "").trim();
      for (const [label, text] of [["El texto", caption], ["El primer comentario", firstComment]] as const) {
        if (text.length > CAPTION_MAX) throw bad(`${label} pasa de ${CAPTION_MAX} caracteres`);
        if (hashtagCount(text) > HASHTAGS_MAX) throw bad(`${label} lleva más de ${HASHTAGS_MAX} hashtags`);
      }
      if (input.coverOffsetMs != null && (input.coverOffsetMs < 0 || input.coverOffsetMs > 15 * 60_000)) throw bad("Portada no válida");

      const st = await status();
      if (!st.configured || !st.connected) throw bad("La cuenta de Instagram no está conectada", "FAILED_PRECONDITION");
      if (st.needsReconnect) throw bad("Instagram ya no acepta el acceso: gestión tiene que volver a conectar la cuenta", "FAILED_PRECONDITION");
      if (firstComment && !st.canComment) throw bad("Para el primer comentario, gestión tiene que volver a conectar la cuenta (falta ese permiso)");
      const withLocation = !story && !!input.withLocation;
      if (withLocation && !st.locationId) throw bad("Aún no hay ubicación del local: gestión la pone en Redes sociales");

      const found = await CustomerPhoto.find({
        _id: { $in: ids },
        staffId: { $exists: true },
        status: "APROBADA",
        url: { $exists: true },
        processing: { $ne: true },
      })
        .select("mediaType")
        .lean();
      if (found.length !== ids.length) throw bad("Alguna foto ya no está aprobada: elige otra vez");
      // La portada solo tiene sentido en un Reel (un video solo en una publicacion).
      const isReel = !story && ids.length === 1 && found[0].mediaType === "VIDEO";

      // Una a la vez (Instagram limita las publicaciones), y un tope diario por si algo se repite.
      if (await InstagramPost.exists({ status: "PUBLICANDO" })) throw bad("Ya se está publicando otra: espera a que termine");
      const since = new Date(Date.now() - 24 * 3600_000);
      if ((await InstagramPost.countDocuments({ createdAt: { $gte: since }, status: { $ne: "ERROR" } })) >= POSTS_PER_DAY) {
        throw bad(`Ya van ${POSTS_PER_DAY} publicaciones en 24 horas: espera un poco`);
      }

      const post = await InstagramPost.create({
        staffId: new Types.ObjectId(staff.id),
        photoIds: ids.map((id) => new Types.ObjectId(id)),
        kind: story ? "STORY" : "FEED",
        caption,
        firstComment: firstComment || undefined,
        locationId: withLocation ? st.locationId ?? undefined : undefined,
        coverOffsetMs: isReel && input.coverOffsetMs != null ? Math.round(input.coverOffsetMs) : undefined,
      });
      enqueuePublish(post._id.toString());
      const [item] = await toItems([post.toObject() as PostLean]);
      return item;
    },
  },
};
