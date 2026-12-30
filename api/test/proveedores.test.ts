/** Proveedores enlazados a insumos: el precio del habitual fija el coste de las recetas. */
import { api, BARRA, carta, GESTION, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Preparation, Recipe, Supply } from "../src/modules/inventory/model";
import { Supplier } from "../src/modules/suppliers/model";

usarLocal();
beforeEach(async () => {
  await Promise.all([Supply.deleteMany({}), Supplier.deleteMany({}), Recipe.deleteMany({}), Preparation.deleteMany({})]);
});

const PRECIOS = `{ id prices { id priceCents supplyId packQty main } }`;
const insumo = async (name = "Leche", extra = {}) =>
  (await Supply.create({ name, nameKey: name.toLowerCase(), unit: "ml", minStock: 0, ...extra })).id as string;
/** Proveedor con un solo precio. */
async function proveedor(name: string, priceCents: number) {
  const { id } = await api(GESTION, `mutation($input: SupplierInput!) { createSupplier(input: $input) { id } }`, { input: { name } });
  const s = await api(GESTION, `mutation($id: ID!, $input: SupplierPriceInput!) { addSupplierPrice(supplierId: $id, input: $input) ${PRECIOS} }`, {
    id, input: { product: "Leche", priceCents },
  });
  return { supplierId: id as string, priceId: s.prices[0].id as string };
}
type Precio = Awaited<ReturnType<typeof proveedor>>;
const enlazar = async (p: Precio, supplyId: string, packQty: number, main: boolean, quien: Parameters<typeof api>[0] = GESTION) =>
  (await api(quien, `mutation($supplierId: ID!, $priceId: ID!, $supplyId: ID!, $packQty: Float!, $main: Boolean!) {
    linkSupplierPrice(supplierId: $supplierId, priceId: $priceId, supplyId: $supplyId, packQty: $packQty, main: $main) ${PRECIOS} }`, { ...p, supplyId, packQty, main })).prices[0];
const cambiarPrecio = (p: Precio, priceCents: number) =>
  api(GESTION, `mutation($supplierId: ID!, $priceId: ID!, $input: SupplierPriceInput!) { updateSupplierPrice(supplierId: $supplierId, priceId: $priceId, input: $input) ${PRECIOS} }`, {
    ...p, input: { product: "Leche", priceCents },
  });
const coste = async (id: string) => {
  const s = await Supply.findById(id).lean();
  return { precio: s!.packPriceCents, trae: s!.packQty, habitual: s!.supplierPriceId?.toString() ?? null };
};

test("el precio del proveedor habitual llega al coste del producto, y sus cambios tambien", async () => {
  const leche = await insumo();
  await Recipe.create({ menuItemId: carta.torta, lines: [{ supplyId: leche, qty: 200, onlyTakeaway: false }] });
  const torta = async () => (await api<any[]>(GESTION, `{ productCosts { menuItemId costCents } }`)).find((c) => c.menuItemId === carta.torta).costCents;
  const p = await proveedor("A", 5000);
  assert.equal((await enlazar(p, leche, 1000, true)).main, true);
  assert.equal(await torta(), 1000);
  await cambiarPrecio(p, 6000);
  assert.equal(await torta(), 1200);
});

test("enlazar sin ser el habitual no toca el coste; al cambiar de habitual, manda el nuevo", async () => {
  const leche = await insumo();
  const a = await proveedor("A", 5000);
  const b = await proveedor("B", 9000);
  await enlazar(a, leche, 1000, true);
  assert.equal((await enlazar(b, leche, 2000, false)).main, false);
  assert.deepEqual(await coste(leche), { precio: 5000, trae: 1000, habitual: a.priceId });
  // Del mas barato al mas caro por ml, no por paquete.
  const ofertas = await api<any[]>(GESTION, `query($id: ID!) { supplyOffers(supplyId: $id) { supplierName price { main } } }`, { id: leche });
  assert.deepEqual(ofertas.map((o) => [o.supplierName, o.price.main]), [["B", false], ["A", true]]);
  await enlazar(b, leche, 2000, true);
  await cambiarPrecio(a, 1);
  assert.deepEqual(await coste(leche), { precio: 9000, trae: 2000, habitual: b.priceId });
});

test("al quitar el enlace, el precio, el proveedor o el habitual, el insumo se queda con el ultimo precio", async () => {
  const quitar = [
    (p: Precio) => api(GESTION, `mutation($supplierId: ID!, $priceId: ID!) { unlinkSupplierPrice(supplierId: $supplierId, priceId: $priceId) { id } }`, p),
    (p: Precio) => api(GESTION, `mutation($supplierId: ID!, $priceId: ID!) { deleteSupplierPrice(supplierId: $supplierId, priceId: $priceId) { id } }`, p),
    (p: Precio) => api(GESTION, `mutation($supplierId: ID!) { deleteSupplier(id: $supplierId) }`, { supplierId: p.supplierId }),
    (p: Precio, leche: string) => enlazar(p, leche, 1000, false),
  ];
  for (const [i, accion] of quitar.entries()) {
    const leche = await insumo(`Leche ${i}`);
    const p = await proveedor(`P${i}`, 5000);
    await enlazar(p, leche, 1000, true);
    await accion(p, leche);
    assert.deepEqual(await coste(leche), { precio: 5000, trae: 1000, habitual: null });
  }
});

test("si se enlaza a otro insumo, deja de ser el habitual del anterior", async () => {
  const [mal, bien] = [await insumo("Mal"), await insumo("Bien")];
  const p = await proveedor("A", 5000);
  await enlazar(p, mal, 1000, true);
  await enlazar(p, bien, 1000, true);
  assert.equal((await coste(mal)).habitual, null);
  assert.equal((await coste(bien)).habitual, p.priceId);
});

test("permisos y validaciones", async () => {
  const leche = await insumo();
  const p = await proveedor("A", 5000);
  await assert.rejects(enlazar(p, leche, 1000, true, BARRA), /permiso/);
  await assert.rejects(enlazar(p, leche, 0, true), /trae/);
  await assert.rejects(enlazar(p, carta.torta, 1000, true), /Insumo/);
  await assert.rejects(enlazar(await proveedor("Gratis", 0), leche, 1000, true), /precio/);
  const guacamole = await insumo("Guacamole");
  await Preparation.create({ supplyId: guacamole, yieldQty: 100, lines: [{ supplyId: leche, qty: 1 }] });
  await assert.rejects(enlazar(p, guacamole, 1000, true), /elaboración/);
  await enlazar(p, leche, 1000, true);
  await assert.rejects(cambiarPrecio(p, 0), /no puede ser 0/);
});

test("con proveedor habitual, el insumo no cambia de precio ni de unidad; borrarlo quita el enlace", async () => {
  const leche = await insumo();
  const p = await proveedor("A", 5000);
  await enlazar(p, leche, 1000, true);
  const editar = (cambios = {}) =>
    api(GESTION, `mutation($id: ID!, $input: SupplyInput!) { updateSupply(id: $id, input: $input) { name packPriceCents } }`, {
      id: leche, input: { name: "Leche entera", unit: "ml", minStock: 5, ...cambios },
    });
  await assert.rejects(editar({ packPriceCents: 1, packQty: 1000 }), /proveedor habitual/);
  await assert.rejects(editar({ packPriceCents: null, packQty: null }), /proveedor habitual/);
  await assert.rejects(editar({ unit: "g" }), /unidad/);
  assert.equal((await editar()).packPriceCents, 5000);
  assert.equal((await editar({ packPriceCents: 5000, packQty: 1000 })).name, "Leche entera");
  await api(GESTION, `mutation($id: ID!) { deleteSupply(id: $id) }`, { id: leche });
  const [s] = await api<any[]>(GESTION, `{ suppliers ${PRECIOS} }`);
  assert.deepEqual({ ...s.prices[0] }, { id: p.priceId, priceCents: 5000, supplyId: null, packQty: null, main: false });
});

test("un proveedor es de productos, de servicios o de ambos; editar sin decirlo no lo cambia", async () => {
  const crear = (input: object) => api(GESTION, `mutation($input: SupplierInput!) { createSupplier(input: $input) { id kind } }`, { input });
  const editar = (id: string, input: object) =>
    api(GESTION, `mutation($id: ID!, $input: SupplierInput!) { updateSupplier(id: $id, input: $input) { kind } }`, { id, input });
  assert.equal((await crear({ name: "Lácteos" })).kind, "PRODUCTOS");
  const tecnico = await crear({ name: "Técnico", kind: "SERVICIOS" });
  assert.equal(tecnico.kind, "SERVICIOS");
  assert.equal((await editar(tecnico.id, { name: "Técnico de la cafetera" })).kind, "SERVICIOS");
  assert.equal((await editar(tecnico.id, { name: "Técnico", kind: "AMBOS" })).kind, "AMBOS");
  // Los de antes de existir el campo.
  await Supplier.collection.insertOne({ name: "Antiguo", prices: [], files: [] } as any);
  const todos = await api<any[]>(GESTION, `{ suppliers { name kind } }`);
  assert.equal(todos.find((s) => s.name === "Antiguo").kind, "PRODUCTOS");
});
