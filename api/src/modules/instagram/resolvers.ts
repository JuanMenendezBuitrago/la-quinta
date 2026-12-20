import crypto from "crypto";
import { GraphQLError } from "graphql";
import { Types } from "mongoose";
import { redisClient } from "../../config/redis";
import { GraphQLContext, requireOwnStaffSession, requireSocialMedia } from "../../graphql/context";
import { CustomerPhoto } from "../photos/model";
import { StaffUser } from "../users/model";
import { encryptToken } from "./crypto";
import { exchangeCode, GraphError, igUsername, inspectToken, loginDialogUrl, metaConfigured } from "./graph";
import { CAPTION_MAX, CAROUSEL_MAX, HASHTAGS_MAX, InstagramConnection, InstagramPost, InstagramPostDoc, POSTS_PER_DAY } from "./model";
import { enqueuePublish } from "./publish";

const STATE_TTL = 600;
const stateKey = (state: string) => `ig-oauth-state:${state}`;

function bad(message: string, code = "BAD_USER_INPUT") {
  return new GraphQLError(message, { extensions: { code } });
}

async function status() {
  const conn = await InstagramConnection.findOne({ key: "main" }).lean();
  return {
    configured: metaConfigured(),
    connected: !!conn,
    username: conn?.username ?? null,
    expiresAt: conn?.expiresAt?.toISOString() ?? null,
    needsReconnect: !!conn && (conn.invalid || (!!conn.expiresAt && conn.expiresAt <= new Date())),
  };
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
    caption: p.caption,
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
        const { accounts, expiresAt } = await inspectToken(token);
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
      return status();
    },
    disconnectInstagram: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      await InstagramConnection.deleteOne({ key: "main" });
      return status();
    },
    publishToInstagram: async (_: unknown, args: { photoIds: string[]; caption: string }, ctx: GraphQLContext) => {
      const staff = requireSocialMedia(ctx);
      const ids = [...new Set(args.photoIds)];
      if (ids.length === 0) throw bad("Elige al menos una foto o un vídeo");
      if (ids.length > CAROUSEL_MAX) throw bad(`Como mucho ${CAROUSEL_MAX} fotos o vídeos por publicación`);
      if (!ids.every((id) => Types.ObjectId.isValid(id))) throw bad("Foto no válida");
      const caption = args.caption.trim();
      if (caption.length > CAPTION_MAX) throw bad(`El texto pasa de ${CAPTION_MAX} caracteres`);
      if ((caption.match(/#[^\s#]+/g) ?? []).length > HASHTAGS_MAX) throw bad(`Instagram admite como mucho ${HASHTAGS_MAX} hashtags`);

      const st = await status();
      if (!st.configured || !st.connected) throw bad("La cuenta de Instagram no está conectada", "FAILED_PRECONDITION");
      if (st.needsReconnect) throw bad("Instagram ya no acepta el acceso: gestión tiene que volver a conectar la cuenta", "FAILED_PRECONDITION");

      const found = await CustomerPhoto.countDocuments({
        _id: { $in: ids },
        staffId: { $exists: true },
        status: "APROBADA",
        url: { $exists: true },
        processing: { $ne: true },
      });
      if (found !== ids.length) throw bad("Alguna foto ya no está aprobada: elige otra vez");

      // Una a la vez (Instagram limita las publicaciones), y un tope diario por si algo se repite.
      if (await InstagramPost.exists({ status: "PUBLICANDO" })) throw bad("Ya se está publicando otra: espera a que termine");
      const since = new Date(Date.now() - 24 * 3600_000);
      if ((await InstagramPost.countDocuments({ createdAt: { $gte: since }, status: { $ne: "ERROR" } })) >= POSTS_PER_DAY) {
        throw bad(`Ya van ${POSTS_PER_DAY} publicaciones en 24 horas: espera un poco`);
      }

      const post = await InstagramPost.create({
        staffId: new Types.ObjectId(staff.id),
        photoIds: ids.map((id) => new Types.ObjectId(id)),
        caption,
      });
      enqueuePublish(post._id.toString());
      const [item] = await toItems([post.toObject() as PostLean]);
      return item;
    },
  },
};
