import fs from "fs/promises";
import path from "path";
import { UPLOAD_DIR } from "./router";
import { removeWebpCopy } from "./webp";
import { MenuItem } from "../menu/model";
import { Coffee } from "../coffee/model";
import { HeroSlide } from "../hero/model";
import { Preparation, Recipe } from "../inventory/model";

// Imagenes subidas por gestion (POST /uploads/): directamente en /uploads/, sin subcarpeta.
const IMAGE_UPLOAD_PATTERN = /^\/uploads\/[\w.-]+$/;

/**
 * Borra una imagen de /uploads/ que se acaba de reemplazar o quitar, si ya no la usa nadie: la
 * carta, los cafes, la portada y las fotos de los pasos de las recetas comparten esa carpeta, y un producto duplicado comparte la suya.
 * Las URL externas y las de subcarpetas (avatares, fotos de clientes, recibos) no se tocan.
 */
export async function removeImageIfUnused(url: string | null | undefined) {
  if (!url || !IMAGE_UPLOAD_PATTERN.test(url)) return;
  const [menu, coffee, hero, recipe, preparation] = await Promise.all([
    MenuItem.exists({ $or: [{ imageUrl: url }, { extraImageUrls: url }, { "tileVideo.url": url }, { "tileVideo.posterUrl": url }] }),
    Coffee.exists({ imageUrl: url }),
    HeroSlide.exists({ imageUrl: url }),
    Recipe.exists({ "steps.imageUrl": url }),
    Preparation.exists({ "steps.imageUrl": url }),
  ]);
  if (menu || coffee || hero || recipe || preparation) return;
  try {
    const name = path.basename(url);
    await fs.unlink(path.join(UPLOAD_DIR, name));
    await removeWebpCopy(UPLOAD_DIR, name);
  } catch {
    // ya no existia
  }
}
