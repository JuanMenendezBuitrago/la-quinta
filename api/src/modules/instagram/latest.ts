import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { run } from "../photos/video";
import { SiteSettings } from "../settings/model";
import { decryptToken } from "./crypto";
import { GraphError, latestMedia, metaConfigured, profilePicture } from "./graph";
import { InstagramConnection, InstagramLatest, InstagramLatestDoc } from "./model";

/**
 * Ultima publicacion de la cuenta del local, para la portada. Se lee cada cierto tiempo (y al
 * conectar o publicar desde el panel) y se guarda con una copia de la imagen: las direcciones de
 * Instagram caducan, y asi el navegador del cliente no se conecta con Meta. Que se enseñe y donde lo
 * dice la configuracion (homeInstagramEnabled / homeInstagramPosition); aqui se guarda siempre, para
 * que al activarla salga al momento.
 */
const UPLOAD_DIR = path.join(__dirname, "../../../uploads");
const FEED_PREFIX = "/uploads/instagram-feed/";
const FEED_DIR = path.join(UPLOAD_DIR, "instagram-feed");
const REFRESH_MS = 30 * 60_000;
/** Sin poder leer la cuenta este tiempo (p. ej. acceso caducado), deja de salir: seria vieja. */
const MAX_STALE_MS = 7 * 24 * 3600_000;
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const CAPTION_SHOWN = 300;

async function saveImage(url: string, maxWidth = 1080) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`la imagen respondio ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE_BYTES) throw new Error("imagen demasiado grande");
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > MAX_IMAGE_BYTES) throw new Error("imagen demasiado grande");
  await fs.mkdir(FEED_DIR, { recursive: true });
  const id = crypto.randomUUID();
  const source = path.join(FEED_DIR, `${id}.tmp`);
  try {
    await fs.writeFile(source, data);
    // Se vuelve a codificar: siempre queda un JPEG, sin metadatos y de como mucho maxWidth de ancho.
    await run("ffmpeg", ["-nostdin", "-y", "-i", source, "-vf", `scale='min(${maxWidth},iw)':-2`, "-frames:v", "1", "-map_metadata", "-1", "-q:v", "3", path.join(FEED_DIR, `${id}.jpg`)], 60_000);
  } finally {
    await fs.unlink(source).catch(() => {});
  }
  return `${FEED_PREFIX}${id}.jpg`;
}

/** Borra las copias que ya no se usan; las de hoy no, por si alguien tiene la portada abierta. */
async function cleanImages(current: (string | null)[]) {
  const keep = current.filter((u): u is string => !!u).map((u) => path.basename(u));
  const names = await fs.readdir(FEED_DIR).catch(() => [] as string[]);
  for (const name of names) {
    if (keep.includes(name)) continue;
    const file = path.join(FEED_DIR, name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > 24 * 3600_000) await fs.unlink(file).catch(() => {});
  }
}

/** Foto de perfil: se baja solo si ha cambiado. Si falla, se queda la que hubiera (o el logo). */
async function readAvatar(igUserId: string, token: string, saved: InstagramLatestDoc | null) {
  const before = { avatarUrl: saved?.avatarUrl ?? null, avatarSource: saved?.avatarSource ?? null };
  try {
    const url = await profilePicture(igUserId, token);
    if (!url) return { avatarUrl: null, avatarSource: null };
    // Los parametros de la direccion (firma, caducidad) cambian cada vez; el archivo, no.
    const source = new URL(url).pathname;
    if (before.avatarUrl && before.avatarSource === source) return before;
    return { avatarUrl: await saveImage(url, 160), avatarSource: source };
  } catch (err) {
    console.warn("[instagram] no se pudo leer la foto de perfil:", err instanceof Error ? err.message : err);
    return before;
  }
}

async function refresh() {
  if (!metaConfigured()) return;
  const conn = await InstagramConnection.findOne({ key: "main" }).lean();
  const token = conn && !conn.invalid ? decryptToken(conn.tokenCipher) : null;
  if (!conn || !token) return;
  try {
    const media = await latestMedia(conn.igUserId, token);
    const saved = await InstagramLatest.findOne({ key: "main" }).lean();
    if (!media) {
      await InstagramLatest.deleteOne({ key: "main" });
      return;
    }
    // La misma de antes: no se vuelve a descargar (el texto si, se puede editar en Instagram).
    const same = saved?.igMediaId === media.id && saved.igUserId === conn.igUserId;
    const imageUrl = same ? saved.imageUrl : await saveImage(media.imageUrl);
    const avatar = await readAvatar(conn.igUserId, token, saved?.igUserId === conn.igUserId ? saved : null);
    await InstagramLatest.updateOne(
      { key: "main" },
      {
        $set: {
          igUserId: conn.igUserId,
          igMediaId: media.id,
          caption: media.caption,
          permalink: media.permalink,
          isVideo: media.isVideo,
          imageUrl,
          ...avatar,
          publishedAt: media.publishedAt,
          fetchedAt: new Date(),
        },
      },
      { upsert: true }
    );
    await cleanImages([imageUrl, avatar.avatarUrl]);
  } catch (err) {
    // Solo si sigue siendo el mismo acceso: gestion puede haber reconectado mientras tanto.
    if (err instanceof GraphError && err.tokenInvalid) {
      await InstagramConnection.updateOne({ key: "main", tokenCipher: conn.tokenCipher }, { $set: { invalid: true } });
    }
    console.warn("[instagram] no se pudo leer la ultima publicacion:", err instanceof Error ? err.message : err);
  }
}

let queue: Promise<void> = Promise.resolve();

/** En segundo plano y de una en una. Nunca lanza. */
export function refreshLatestPost() {
  queue = queue.then(refresh).catch((err) => console.warn("[instagram] ultima publicacion:", err instanceof Error ? err.message : err));
  return queue;
}

export function startLatestPostScheduler() {
  void refreshLatestPost();
  setInterval(() => void refreshLatestPost(), REFRESH_MS).unref();
}

/** Lo que sale en la portada, o null (desactivada, sin conectar, sin publicaciones o ya vieja). */
export async function latestPostForHome() {
  const settings = await SiteSettings.findOne().select("homeInstagramEnabled homeInstagramPosition").lean();
  if (!settings?.homeInstagramEnabled) return null;
  const [post, conn] = await Promise.all([
    InstagramLatest.findOne({ key: "main" }).lean(),
    InstagramConnection.findOne({ key: "main" }).select("igUserId username").lean(),
  ]);
  if (!post || !conn || post.igUserId !== conn.igUserId) return null;
  if (Date.now() - post.fetchedAt.getTime() > MAX_STALE_MS) return null;
  const chars = Array.from(post.caption);
  return {
    id: post.igMediaId,
    username: conn.username,
    caption: chars.length > CAPTION_SHOWN ? `${chars.slice(0, CAPTION_SHOWN).join("").trimEnd()}…` : post.caption,
    permalink: post.permalink,
    imageUrl: post.imageUrl,
    avatarUrl: post.avatarUrl ?? null,
    isVideo: post.isVideo,
    publishedAt: post.publishedAt.toISOString(),
    position: settings.homeInstagramPosition ?? "FINAL",
  };
}
