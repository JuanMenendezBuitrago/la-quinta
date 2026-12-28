/** Orden de la carta y tamaño de las casillas. */
import { api, carta, cliente, GESTION, usarLocal } from "./local";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { MenuItem } from "../src/modules/menu/model";

usarLocal();

const bebidas = async () => {
  const menu = await api<any[]>({ cliente: await cliente() }, `{ menu { name items { id name tileSize } } }`);
  return menu.find((c) => c.name === "Bebidas").items as { id: string; name: string; tileSize: string }[];
};
const nombres = async () => (await bebidas()).map((i) => i.name);
const editar = (input: Record<string, unknown>) =>
  api(GESTION, `mutation($id: ID!, $input: MenuItemInput!) { updateMenuItem(id: $id, input: $input) { id } }`, {
    id: carta.agua,
    input: { categoryId: carta.bebidas, name: "Agua", priceCents: 3000, ...input },
  });

test("editar un producto no lo mueve de sitio, y destacarlo lo pone el primero", async () => {
  // Como los productos antiguos: sin los campos en la base de datos.
  await MenuItem.collection.updateMany({}, { $unset: { featured: "", tileSize: "" } });
  assert.deepEqual(await nombres(), ["Café", "Agua"]);
  await MenuItem.collection.updateOne({ _id: new Types.ObjectId(carta.agua) }, { $set: { featured: false } });
  assert.deepEqual(await nombres(), ["Café", "Agua"]);
  await editar({});
  assert.deepEqual(await nombres(), ["Café", "Agua"]);
  await api(GESTION, `mutation($id: ID!) { setMenuItemFeatured(id: $id, featured: true) { id } }`, { id: carta.agua });
  assert.deepEqual(await nombres(), ["Agua", "Café"]);
});

test("el tamaño es NORMAL mientras no se elija otro, y no cambia si se omite", async () => {
  const tamano = async () => (await bebidas()).find((i) => i.id === carta.agua)!.tileSize;
  assert.equal(await tamano(), "NORMAL");
  await editar({ tileSize: "GRANDE" });
  assert.equal(await tamano(), "GRANDE");
  await editar({});
  assert.equal(await tamano(), "GRANDE");
});
