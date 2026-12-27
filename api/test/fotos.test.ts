/** A quien, y de que producto, se le pide una foto en la carta tras su pedido. */
import { api, carta, cliente, configurar, estado, linea, tomar, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Types } from "mongoose";
import { MenuItem } from "../src/modules/menu/model";
import { Order } from "../src/modules/orders/model";
import { CustomerPhoto, type PhotoStatus } from "../src/modules/photos/model";

usarLocal();
beforeEach(async () => {
  await configurar({});
  await MenuItem.updateMany({}, { $unset: { imageUrl: 1 }, $set: { realPhoto: false } });
});

const sugerencia = (c: string) =>
  api({ cliente: c }, `{ myPhotoSuggestion { orderId menuItemId menuItemName hasImage givesStamp } }`);
async function servido(c: string, ...items: string[]) {
  const id = await tomar({ customerId: c, items: items.map((i) => linea(i)) });
  await estado(id, "ENTREGADO");
  return id;
}
const foto = (c: string, orderId: string, menuItemId: string, status: PhotoStatus) =>
  CustomerPhoto.create({ customerId: c, orderId, menuItemId, menuItemName: "x", status, consentAt: new Date(), consentVersion: "prueba" });

test("solo con el pedido entregado, y solo a su cliente", async () => {
  const c = await cliente();
  const id = await tomar({ customerId: c, items: [linea(carta.cafe)] });
  assert.equal(await sugerencia(c), null);
  await estado(id, "ENTREGADO");
  assert.deepEqual({ ...(await sugerencia(c)) }, { orderId: id, menuItemId: carta.cafe, menuItemName: "Café", hasImage: false, givesStamp: true });
  assert.equal(await sugerencia(await cliente()), null);
});

test("primero lo que no tiene imagen, luego lo de IA; con foto real, nada", async () => {
  const c = await cliente();
  await servido(c, carta.cafe, carta.torta);
  assert.equal((await sugerencia(c)).menuItemId, carta.torta); // la de mas precio
  await MenuItem.updateOne({ _id: carta.torta }, { imageUrl: "/uploads/ia.webp" });
  assert.equal((await sugerencia(c)).menuItemId, carta.cafe);
  await MenuItem.updateOne({ _id: carta.cafe }, { imageUrl: "/uploads/real.webp", realPhoto: true });
  const s = await sugerencia(c);
  assert.deepEqual([s.menuItemId, s.hasImage], [carta.torta, true]);
  await MenuItem.updateOne({ _id: carta.torta }, { realPhoto: true });
  assert.equal(await sugerencia(c), null);
});

test("no se insiste con lo ya enviado; una rechazada en otro pedido si se puede repetir", async () => {
  const c = await cliente();
  const id = await servido(c, carta.cafe);
  const f = await foto(c, id, carta.cafe, "RECHAZADA");
  assert.equal(await sugerencia(c), null);
  await CustomerPhoto.updateOne({ _id: f._id }, { orderId: new Types.ObjectId() });
  assert.equal((await sugerencia(c)).menuItemId, carta.cafe);
  await CustomerPhoto.updateOne({ _id: f._id }, { status: "PENDIENTE" });
  assert.equal(await sugerencia(c), null);
});

test("pasados dos dias ya no se pide", async () => {
  const c = await cliente();
  const id = await servido(c, carta.cafe);
  await Order.updateOne({ _id: id }, { deliveredAt: new Date(Date.now() - 49 * 3600_000) });
  assert.equal(await sugerencia(c), null);
});

test("no promete sello con la tarjeta llena ni si las fotos no dan", async () => {
  const llena = await cliente(10);
  await servido(llena, carta.cafe);
  assert.equal((await sugerencia(llena)).givesStamp, false);
  const c = await cliente();
  await servido(c, carta.cafe);
  await configurar({ maxPhotoStampsPerCard: 0 });
  assert.equal((await sugerencia(c)).givesStamp, false);
});
