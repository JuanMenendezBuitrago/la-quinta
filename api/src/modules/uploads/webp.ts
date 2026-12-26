import fs from "fs/promises";
import path from "path";
import type { NextFunction, Request, Response } from "express";
import sharp from "sharp";

// El VPS tiene un solo procesador: una conversion no debe acaparar mas de un hilo.
sharp.concurrency(1);
sharp.cache(false);

/** Copias WebP de las fotos sueltas de uploads/, en uploads/webp/<archivo original>.webp. */
const WEBP_FOLDER = "webp";
const QUALITY = 75;
// Solo las sueltas (carta, cafes, portada, pasos). Las de clientes y avatares, en subcarpetas, no: al
// rechazar una foto no debe quedar otra copia. Los GIF tampoco: perderian la animacion.
const CONVERTIBLE = /^\/([\w-]+\.(?:jpe?g|png))$/i;

/** Conversiones en marcha: varias visitas a la vez a una foto nueva la convierten una sola vez. */
const converting = new Map<string, Promise<boolean>>();
/** Fotos que se sirven tal cual: no se pudieron convertir o en WebP pesaban mas. */
const keepOriginal = new Set<string>();

function webpPath(uploadDir: string, name: string) {
  return path.join(uploadDir, WEBP_FOLDER, `${name}.webp`);
}

function exists(file: string) {
  return fs.access(file).then(
    () => true,
    () => false
  );
}

async function convert(uploadDir: string, name: string): Promise<boolean> {
  const target = webpPath(uploadDir, name);
  try {
    const original = await fs.readFile(path.join(uploadDir, name));
    // rotate(): aplica la orientacion del EXIF, que se pierde al convertir.
    const webp = await sharp(original).rotate().webp({ quality: QUALITY }).toBuffer();
    if (webp.length >= original.length) {
      keepOriginal.add(name);
      return false;
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    // Con otro nombre y luego rename: nunca se sirve una copia a medio escribir.
    await fs.writeFile(`${target}.tmp`, webp);
    await fs.rename(`${target}.tmp`, target);
    return true;
  } catch (err) {
    keepOriginal.add(name);
    console.error(`[uploads] no se pudo pasar a WebP ${name}:`, err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Sirve en WebP las fotos de la carta a los navegadores que lo admiten, con la misma direccion; el
 * resto (y quien no lo pida, como algunas vistas previas de enlaces) recibe el original. La copia se
 * hace la primera vez que se pide. Va delante del express.static de /uploads.
 */
export function serveWebp(uploadDir: string) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const name = CONVERTIBLE.exec(req.path)?.[1];
    if (!name || (req.method !== "GET" && req.method !== "HEAD")) return next();
    // La respuesta depende de Accept: que ninguna cache intermedia de WebP a quien no lo admite.
    res.vary("Accept");
    if (!req.headers.accept?.includes("image/webp") || keepOriginal.has(name)) return next();
    // Sin original no hay copia que valga: 404 como siempre.
    if (!(await exists(path.join(uploadDir, name)))) return next();

    if (!(await exists(webpPath(uploadDir, name)))) {
      let job = converting.get(name);
      if (!job) {
        job = convert(uploadDir, name).finally(() => converting.delete(name));
        converting.set(name, job);
      }
      if (!(await job)) return next();
    }
    req.url = `/${WEBP_FOLDER}/${name}.webp`;
    next();
  };
}

/** Borra la copia WebP de una foto que se acaba de borrar. */
export async function removeWebpCopy(uploadDir: string, name: string) {
  keepOriginal.delete(name);
  await fs.rm(webpPath(uploadDir, name), { force: true });
}

/**
 * Pasa a WebP un archivo recien subido y borra el original: queda uno solo, con otro nombre (el mismo
 * con .webp), que es el que devuelve. Lanza si no es una imagen legible; entonces el original sigue ahi.
 */
export async function replaceWithWebp(file: string): Promise<string> {
  const { dir, name } = path.parse(file);
  // El tope de pixeles evita que un archivo pequeño que se expande enorme agote la memoria del
  // servidor: la web ya manda como mucho 1600 px de lado. Sin EXIF (sharp no lo copia).
  const webp = await sharp(await fs.readFile(file), { limitInputPixels: 40_000_000 }).rotate().webp({ quality: 80 }).toBuffer();
  const target = path.join(dir, `${name}.webp`);
  await fs.writeFile(target, webp);
  if (target !== file) await fs.unlink(file);
  return target;
}
