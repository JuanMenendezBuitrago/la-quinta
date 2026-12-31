/** Videos en movimiento en la casilla de la carta: maximo de productos, quitarlos y sus archivos. */
import { api, BARRA, carta, GESTION, staffIds, usarLocal } from "./local";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, beforeEach, test } from "node:test";
import { MenuItem } from "../src/modules/menu/model";
import { CustomerPhoto } from "../src/modules/photos/model";
import { PHOTO_DIR, UPLOAD_DIR } from "../src/modules/uploads/router";

usarLocal();
// Un ffmpeg de mentira (en CI no hay): escribe algo en el archivo de salida, que es el ultimo argumento.
const bin = fs.mkdtempSync(path.join(os.tmpdir(), "lq-ffmpeg-"));
const creados: string[] = [];
const antes = new Set<string>();
before(() => {
  fs.writeFileSync(path.join(bin, "ffmpeg"), '#!/bin/sh\nfor f; do :; done\necho clip > "$f"\n', { mode: 0o755 });
  process.env.PATH = `${bin}:${process.env.PATH}`;
  for (const f of fs.readdirSync(UPLOAD_DIR)) antes.add(f);
});
const nuevos = () => fs.readdirSync(UPLOAD_DIR).filter((f) => !antes.has(f) && /\.(mp4|jpg)$/.test(f));
after(() => {
  for (const f of creados) fs.rmSync(f, { force: true });
  for (const f of nuevos()) fs.rmSync(path.join(UPLOAD_DIR, f), { force: true });
  fs.rmSync(bin, { recursive: true });
});
beforeEach(async () => {
  await CustomerPhoto.deleteMany({});
  await MenuItem.updateMany({}, { $unset: { imageUrl: 1, tileVideo: 1 } });
});

let n = 0;
async function video(menuItemId: string) {
  const base = `prueba-${process.pid}-${++n}`;
  for (const ext of ["mp4", "jpg"]) {
    const f = path.join(PHOTO_DIR, `${base}.${ext}`);
    fs.writeFileSync(f, "x");
    creados.push(f);
  }
  const doc = await CustomerPhoto.create({
    staffId: staffIds.barra, menuItemId, menuItemName: "x", mediaType: "VIDEO", consentAt: new Date(), consentVersion: "prueba",
    url: `/uploads/photos/${base}.mp4`, posterUrl: `/uploads/photos/${base}.jpg`,
  });
  return doc.id as string;
}
const moderar = (id: string, approve: boolean, setAsMain = false) =>
  api(GESTION, `mutation($id: ID!, $a: Boolean!, $m: Boolean) { moderateProductPhoto(id: $id, approve: $a, setAsMain: $m) { status usedAsMain } }`, { id, a: approve, m: setAsMain });
const quitar = (id: string, quien: Parameters<typeof api>[0] = GESTION) => api(quien, `mutation($id: ID!) { removeTileVideo(id: $id) }`, { id });
const producto = (id: string) => MenuItem.findById(id).lean();

test("aprobado a secas no sale en la casilla; al mostrarlo, si, y sin foto usa su fotograma", async () => {
  const id = await video(carta.cafe);
  assert.deepEqual({ ...(await moderar(id, true)) }, { status: "APROBADA", usedAsMain: false });
  assert.equal((await producto(carta.cafe))!.tileVideo, undefined);
  assert.deepEqual({ ...(await moderar(id, true, true)) }, { status: "APROBADA", usedAsMain: true });
  const p = (await producto(carta.cafe))!;
  assert.equal(p.imageUrl, p.tileVideo!.posterUrl);
  assert.equal(nuevos().length, 2);
  // Se quita: fuera el recorte, y el fotograma se queda porque es la foto principal.
  await assert.rejects(quitar(id, BARRA), /permiso/);
  await quitar(id);
  assert.equal((await producto(carta.cafe))!.tileVideo, undefined);
  assert.deepEqual(nuevos(), [path.basename(p.imageUrl!)]);
});

test("la foto principal que hubiera no cambia; otro video lo reemplaza y al rechazarlo o borrarlo se quita", async () => {
  await MenuItem.updateOne({ _id: carta.torta }, { imageUrl: "/uploads/torta.webp" });
  const [a, b] = [await video(carta.torta), await video(carta.torta)];
  await moderar(a, true, true);
  const primero = (await producto(carta.torta))!.tileVideo!.url;
  await moderar(b, true, true);
  const p = (await producto(carta.torta))!;
  assert.equal(p.imageUrl, "/uploads/torta.webp");
  assert.equal(p.tileVideo!.photoId.toString(), b);
  assert.equal(fs.existsSync(path.join(UPLOAD_DIR, path.basename(primero))), false);
  await moderar(a, false); // ya no es el de la casilla: no la toca
  assert.ok((await producto(carta.torta))!.tileVideo);
  await api(BARRA, `mutation($id: ID!) { withdrawStaffProductPhoto(id: $id) }`, { id: b });
  assert.equal((await producto(carta.torta))!.tileVideo, undefined);
});

test("como mucho en 4 productos; al llegar, no se aprueba y dice cuales son", async () => {
  const categoryId = (await producto(carta.cafe))!.categoryId;
  const items = await MenuItem.create([1, 2, 3, 4, 5].map((i) => ({ name: `Con video ${i}`, categoryId, priceCents: 1000 })));
  for (const i of items.slice(0, 4)) await moderar(await video(i.id), true, true);
  const quinto = await video(items[4].id);
  await assert.rejects(moderar(quinto, true, true), /Ya hay 4 vídeos en la carta \(Con video 1/);
  assert.equal((await CustomerPhoto.findById(quinto).lean())!.status, "PENDIENTE");
  await moderar(await video(items[0].id), true, true); // cambiar el de uno que ya tenia, si
  await MenuItem.deleteMany({ _id: { $in: items.map((i) => i._id) } });
});
