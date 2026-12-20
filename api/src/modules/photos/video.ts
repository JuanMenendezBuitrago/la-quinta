import { execFile } from "child_process";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { CustomerPhoto, PHOTO_UPLOAD_PREFIX } from "./model";

/**
 * Videos de productos que sube el personal. El archivo del movil se convierte con ffmpeg (instalado
 * en la imagen de la API) a un MP4 H.264/AAC de como mucho 1280 px de lado:
 * - lo reproduce cualquier navegador (los iPhone graban en HEVC, que muchos no abren),
 * - pesa mucho menos que el original,
 * - y se quitan los metadatos (el movil guarda la ubicacion GPS, como el EXIF de las fotos).
 * Tambien se saca un fotograma (jpg) para las miniaturas.
 *
 * La conversion tarda (decenas de segundos en el VPS), asi que va aparte de la subida: el registro
 * se crea con processing: true y, al acabar, se le pone la URL. Una sola conversion a la vez, con
 * prioridad baja, para no frenar la API ni los demas servicios del VPS.
 */
export const MAX_VIDEO_SECONDS = 60;
export const VIDEO_MAX_FILE_SIZE = 200 * 1024 * 1024;
export const VIDEO_MIME_TYPES = ["video/mp4", "video/quicktime", "video/webm", "video/3gpp", "video/x-matroska"];
const FFMPEG_TIMEOUT_MS = 10 * 60_000;

export function run(cmd: string, args: string[], timeout = FFMPEG_TIMEOUT_MS) {
  return new Promise<string>((resolve, reject) => {
    execFile(cmd, args, { timeout, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/** Duracion en segundos y si tiene pista de video (null si ffprobe no lo entiende). */
export async function probeVideo(file: string) {
  try {
    const out = await run("ffprobe", ["-v", "error", "-show_entries", "format=duration:stream=codec_type", "-of", "json", file], 30_000);
    const data = JSON.parse(out);
    const hasVideo = (data.streams ?? []).some((s: any) => s.codec_type === "video");
    const duration = Number(data.format?.duration);
    return hasVideo && Number.isFinite(duration) ? { duration } : null;
  } catch {
    return null;
  }
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Pone en cola la conversion del video de ese registro (raw: el archivo tal cual se subio, que se
 * borra al acabar). Si falla, el video queda rechazado con el motivo, para que quien lo subio lo vea.
 */
export function enqueueVideo(photoId: string, raw: string, photoDir: string) {
  queue = queue.then(() => convert(photoId, raw, photoDir)).catch(() => {});
}

async function convert(photoId: string, raw: string, photoDir: string) {
  const name = crypto.randomUUID();
  const video = path.join(photoDir, `${name}.mp4`);
  const poster = path.join(photoDir, `${name}.jpg`);
  try {
    // Lado mayor como mucho 1280 px (vale para videos horizontales y verticales), pares para H.264.
    const scale = "scale='if(gt(iw,ih),min(1280,iw),-2)':'if(gt(iw,ih),-2,min(1280,ih))'";
    await run("nice", [
      "-n", "15", "ffmpeg", "-nostdin", "-y", "-i", raw,
      "-map", "0:v:0", "-map", "0:a:0?",
      "-vf", scale,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-pix_fmt", "yuv420p", "-threads", "2",
      "-c:a", "aac", "-b:a", "96k",
      "-map_metadata", "-1", "-map_chapters", "-1",
      "-movflags", "+faststart",
      "-t", String(MAX_VIDEO_SECONDS),
      video,
    ]);
    await run("ffmpeg", ["-nostdin", "-y", "-ss", "0.5", "-i", video, "-frames:v", "1", "-vf", "scale='min(800,iw)':-2", "-map_metadata", "-1", "-q:v", "4", poster], 60_000);
    const updated = await CustomerPhoto.findOneAndUpdate(
      { _id: photoId, processing: true },
      { $set: { url: `${PHOTO_UPLOAD_PREFIX}${name}.mp4`, posterUrl: `${PHOTO_UPLOAD_PREFIX}${name}.jpg` }, $unset: { processing: 1 } }
    );
    // Lo borraron mientras se convertia: fuera tambien los archivos nuevos.
    if (!updated) await Promise.all([fs.unlink(video).catch(() => {}), fs.unlink(poster).catch(() => {})]);
  } catch {
    await Promise.all([fs.unlink(video).catch(() => {}), fs.unlink(poster).catch(() => {})]);
    await CustomerPhoto.updateOne(
      { _id: photoId, processing: true },
      { $set: { status: "RECHAZADA", rejectReason: "No se pudo procesar el vídeo: prueba a subirlo otra vez" }, $unset: { processing: 1 } }
    );
  } finally {
    await fs.unlink(raw).catch(() => {});
  }
}

/**
 * Al arrancar: los videos que se estaban convirtiendo cuando se paro la API ya no acabaran. Se
 * rechazan con un motivo para que quien los subio lo sepa (el archivo original ya no esta en la cola).
 */
export async function markInterruptedVideos(photoDir: string) {
  await CustomerPhoto.updateMany(
    { processing: true },
    { $set: { status: "RECHAZADA", rejectReason: "Se interrumpió el procesado del vídeo: súbelo otra vez" }, $unset: { processing: 1 } }
  );
  // Originales que quedaron a medias.
  const rawDir = path.join(photoDir, "raw");
  const files = await fs.readdir(rawDir).catch(() => [] as string[]);
  await Promise.all(files.map((f) => fs.unlink(path.join(rawDir, f)).catch(() => {})));
}
