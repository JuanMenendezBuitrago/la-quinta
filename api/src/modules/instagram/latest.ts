import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { run } from "../photos/video";
import { SiteSettings } from "../settings/model";
import { decryptToken } from "./crypto";
import { GraphError, latestMedia, metaConfigured } from "./graph";
import { InstagramConnection, InstagramLatest } from "./model";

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

async function saveImage(url: string) {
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
    // Se vuelve a codificar: siempre queda un JPEG, sin metadatos y de como mucho 1080 px de ancho.
    await run("ffmpeg", ["-nostdin", "-y", "-i", source, "-vf", "scale='min(1080,iw)':-2", "-frames:v", "1", "-map_metadata", "-1", "-q:v", "3", path.join(FEED_DIR, `${id}.jpg`)], 60_000);
  } finally {
    await fs.unlink(source).catch(() => {});
  }
  return `${FEED_PREFIX}${id}.jpg`;
}

/** Borra las copias que ya no se usan; las de hoy no, por si alguien tiene la portada abierta. */
async function cleanImages(current: string | null) {
  const names = await fs.readdir(FEED_DIR).catch(() => [] as string[]);
  for (const name of names) {
    if (current && name === path.basename(current)) continue;
    const file = path.join(FEED_DIR, name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat && Date.now() - stat.mtimeMs > 24 * 3600_000) await fs.unlink(file).catch(() => {});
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
          publishedAt: media.publishedAt,
          fetchedAt: new Date(),
        },
      },
      { upsert: true }
    );
    await cleanImages(imageUrl);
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
    isVideo: post.isVideo,
    publishedAt: post.publishedAt.toISOString(),
    position: settings.homeInstagramPosition ?? "FINAL",
  };
}
