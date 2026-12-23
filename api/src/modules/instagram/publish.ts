import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { env } from "../../config/env";
import { CustomerPhoto, PHOTO_UPLOAD_PREFIX } from "../photos/model";
import { run } from "../photos/video";
import { decryptToken } from "./crypto";
import { createCarousel, createContainer, GraphError, mediaPermalink, MediaInput, postComment, publishContainer, waitContainer } from "./graph";
import { refreshLatestPost } from "./latest";
import { InstagramConnection, InstagramPost } from "./model";

/**
 * Publicacion en segundo plano: la mutacion crea el registro (PUBLICANDO) y responde; esto lo
 * termina. Instagram descarga los archivos de nuestras URL publicas, asi que las fotos se copian
 * antes a uploads/instagram (las de publicaciones recortadas) a una proporcion que acepta (entre 4:5 y 1,91:1; las del
 * movil en vertical son 3:4 y las rechazaria) y en JPEG, el unico formato que admite. Las copias
 * se borran al acabar. Los videos ya son MP4 H.264/AAC (photos/video.ts) y van tal cual.
 */
const UPLOAD_DIR = path.join(__dirname, "../../../uploads");
export const INSTAGRAM_TMP_PREFIX = "/uploads/instagram/";
const TMP_DIR = path.join(UPLOAD_DIR, "instagram");

let queue: Promise<unknown> = Promise.resolve();

export function enqueuePublish(postId: string) {
  queue = queue.then(() => publish(postId)).catch(() => {});
}

async function prepareImage(photoUrl: string, story: boolean) {
  await fs.mkdir(TMP_DIR, { recursive: true });
  const name = `${crypto.randomUUID()}.jpg`;
  const source = path.join(UPLOAD_DIR, "photos", path.basename(photoUrl));
  // Publicacion: recorte centrado, ni mas alta que 4:5 ni mas ancha que 1,91:1 (con algo de margen:
  // el escalado redondea a pares y 900x1126 ya pasa de 4:5); como mucho 1440 px de ancho.
  // Historia: entera (Instagram la encaja en 9:16), solo en JPEG y como mucho 1080 px de ancho.
  const filter = story ? "scale='min(1080,iw)':-2" : "crop='min(iw,ih*1.9)':'min(ih,iw*1.24)',scale='min(1440,iw)':-2";
  await run("ffmpeg", ["-nostdin", "-y", "-i", source, "-vf", filter, "-map_metadata", "-1", "-q:v", "2", path.join(TMP_DIR, name)], 60_000);
  return `${INSTAGRAM_TMP_PREFIX}${name}`;
}

async function removeTemp(files: string[]) {
  await Promise.all(files.map((f) => fs.unlink(path.join(TMP_DIR, path.basename(f))).catch(() => {})));
}

async function publish(postId: string) {
  const post = await InstagramPost.findById(postId);
  if (!post || post.status !== "PUBLICANDO") return;
  const temp: string[] = [];
  try {
    const conn = await InstagramConnection.findOne({ key: "main" });
    const token = conn && !conn.invalid ? decryptToken(conn.tokenCipher) : null;
    if (!conn) throw new GraphError("La cuenta de Instagram no está conectada");
    // Sin token legible (p. ej. cambio JWT_SECRET): como si Meta lo rechazara, hay que reconectar.
    if (!token) throw new GraphError("Token ilegible", 190);

    const photos = await CustomerPhoto.find({ _id: { $in: post.photoIds }, status: "APROBADA", staffId: { $exists: true } }).lean();
    const byId = new Map(photos.map((p) => [p._id.toString(), p]));
    const media: MediaInput[] = [];
    for (const id of post.photoIds) {
      const p = byId.get(id.toString());
      if (!p?.url?.startsWith(PHOTO_UPLOAD_PREFIX)) throw new GraphError("Alguna foto ya no está aprobada: elige otra vez");
      if (p.mediaType === "VIDEO") {
        media.push({ kind: "VIDEO", url: `${env.publicSiteUrl}${p.url}` });
      } else {
        const copy = await prepareImage(p.url, post.kind === "STORY");
        temp.push(copy);
        media.push({ kind: "IMAGE", url: `${env.publicSiteUrl}${copy}` });
      }
    }
    await InstagramPost.updateOne({ _id: post._id }, { $set: { tempFiles: temp } });

    const ig = conn.igUserId;
    const story = post.kind === "STORY";
    let containerId: string;
    if (media.length === 1) {
      containerId = await createContainer(ig, token, media[0], {
        story,
        caption: post.caption,
        locationId: post.locationId,
        thumbOffsetMs: post.coverOffsetMs,
      });
    } else {
      const children: string[] = [];
      for (const m of media) {
        const child = await createContainer(ig, token, m, { carouselItem: true });
        await waitContainer(child, token);
        children.push(child);
      }
      containerId = await createCarousel(ig, token, children, post.caption, post.locationId);
    }
    await waitContainer(containerId, token);
    const mediaId = await publishContainer(ig, token, containerId);
    const permalink = await mediaPermalink(mediaId, token).catch(() => null);
    // El comentario va aparte: si falla, la publicacion ya salio y se avisa solo de eso.
    let commentError: string | undefined;
    if (!story && post.firstComment) {
      try {
        await postComment(mediaId, token, post.firstComment);
      } catch (err) {
        commentError = `No se pudo dejar el primer comentario: ${err instanceof Error ? err.message : "error de Instagram"}`;
      }
    }
    await InstagramPost.updateOne(
      { _id: post._id },
      { $set: { status: "PUBLICADA", igMediaId: mediaId, permalink: permalink ?? undefined, commentError, finishedAt: new Date(), tempFiles: [] } }
    );
    if (!story) void refreshLatestPost(); // la portada la enseña ya
  } catch (err) {
    if (err instanceof GraphError && err.tokenInvalid) await InstagramConnection.updateOne({ key: "main" }, { $set: { invalid: true } });
    const message =
      err instanceof GraphError
        ? err.tokenInvalid
          ? "Instagram ya no acepta el acceso: gestión tiene que volver a conectar la cuenta"
          : err.message
        : "No se pudo preparar la publicación";
    await InstagramPost.updateOne({ _id: post._id }, { $set: { status: "ERROR", error: message, finishedAt: new Date(), tempFiles: [] } });
  } finally {
    await removeTemp(temp);
  }
}

/** Al arrancar: las que se estaban publicando cuando se paro la API no acabaran. */
export async function markInterruptedPosts() {
  const stuck = await InstagramPost.find({ status: "PUBLICANDO" }).select("tempFiles").lean();
  for (const p of stuck) await removeTemp(p.tempFiles ?? []);
  await InstagramPost.updateMany(
    { status: "PUBLICANDO" },
    {
      $set: {
        status: "ERROR",
        error: "Se interrumpió la publicación. Mira en Instagram si salió antes de volver a publicarla",
        finishedAt: new Date(),
        tempFiles: [],
      },
    }
  );
}
