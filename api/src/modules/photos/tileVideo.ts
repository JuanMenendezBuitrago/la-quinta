import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { Types } from "mongoose";
import { MenuItem } from "../menu/model";
import { removeImageIfUnused } from "../uploads/cleanup";
import { UPLOAD_DIR } from "../uploads/router";
import { CustomerPhotoDoc } from "./model";
import { run } from "./video";

/**
 * Videos que se ven en movimiento en la casilla de un producto en la carta. Para que la carta no
 * gaste los datos de los clientes: pocos productos a la vez y, en vez del video entero, un recorte
 * corto, pequeño y sin sonido, con el peso acotado (a 600 kbit/s como mucho, unos 600 KB).
 */
export const MAX_TILE_VIDEOS = 4;
const CLIP_SECONDS = 8;
// Se espera por el en la propia peticion: por debajo del minuto que aguanta nginx.
const CLIP_TIMEOUT_MS = 50_000;

/** Pone el video aprobado en la casilla de su producto (en lugar del que hubiera). */
export async function setTileVideo(photo: CustomerPhotoDoc) {
  const others = await MenuItem.find({ "tileVideo.url": { $exists: true }, _id: { $ne: photo.menuItemId } }).select("name").lean();
  if (others.length >= MAX_TILE_VIDEOS) {
    throw new Error(`Ya hay ${MAX_TILE_VIDEOS} vídeos en la carta (${others.map((o) => o.name).join(", ")}). Quita uno antes, para no gastar demasiados datos a los clientes`);
  }
  if (!(await MenuItem.exists({ _id: photo.menuItemId }))) throw new Error("El producto ya no existe en la carta");

  const name = crypto.randomUUID();
  const url = `/uploads/${name}.mp4`;
  const posterUrl = `/uploads/${name}.jpg`;
  const files = [url, posterUrl].map((u) => path.join(UPLOAD_DIR, path.basename(u)));
  const discard = () => Promise.all(files.map((f) => fs.unlink(f).catch(() => {})));
  const source = (u: string) => path.join(UPLOAD_DIR, "photos", path.basename(u));
  try {
    await run("nice", [
      "-n", "10", "ffmpeg", "-nostdin", "-y", "-i", source(photo.url!),
      "-t", String(CLIP_SECONDS), "-map", "0:v:0", "-an",
      "-vf", "scale='if(gt(iw,ih),min(640,iw),-2)':'if(gt(iw,ih),-2,min(640,ih))',fps=24",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "29", "-maxrate", "600k", "-bufsize", "1200k",
      "-pix_fmt", "yuv420p", "-threads", "2", "-map_metadata", "-1", "-movflags", "+faststart",
      files[0],
    ], CLIP_TIMEOUT_MS);
    await fs.copyFile(source(photo.posterUrl!), files[1]);
  } catch (err) {
    console.error("[photos] no se pudo preparar el video de la carta:", err instanceof Error ? err.message : err);
    await discard();
    throw new Error("No se pudo preparar el vídeo para la carta: inténtalo otra vez");
  }
  const previous = await MenuItem.findByIdAndUpdate(photo.menuItemId, { $set: { tileVideo: { photoId: photo._id, url, posterUrl } } }).select("tileVideo").lean();
  if (!previous) {
    await discard();
    throw new Error("El producto ya no existe en la carta");
  }
  // Sin foto principal: el fotograma, para el carrito, la ficha y demas sitios sin video.
  await MenuItem.updateOne({ _id: photo.menuItemId, imageUrl: { $in: [null, ""] } }, { $set: { imageUrl: posterUrl, realPhoto: true } });
  await removeTileFiles(previous.tileVideo);
}

export async function removeTileFiles(video: { url: string; posterUrl: string } | null | undefined) {
  await removeImageIfUnused(video?.url);
  await removeImageIfUnused(video?.posterUrl);
}

/** Quita ese video de la casilla, si es el que tiene. La foto principal del producto se queda. */
export async function clearTileVideo(photoId: Types.ObjectId) {
  const previous = await MenuItem.findOneAndUpdate({ "tileVideo.photoId": photoId }, { $unset: { tileVideo: 1 } }).select("tileVideo").lean();
  await removeTileFiles(previous?.tileVideo);
}
