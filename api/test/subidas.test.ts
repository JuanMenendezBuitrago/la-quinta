/** Subidas de coste: que queda en el historial, cuando avisa y a que productos afecta. */
import { api, BARRA, carta, GESTION, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { CostChange } from "../src/modules/costs/model";
import { OptionSupply, Preparation, Recipe, Supply } from "../src/modules/inventory/model";
import { Supplier } from "../src/modules/suppliers/model";

usarLocal();
beforeEach(async () => {
  await Promise.all([Supply, Supplier, Recipe, Preparation, OptionSupply, CostChange].map((m) => (m as typeof Supply).deleteMany({})));
});

const insumo = async (name: string, packPriceCents?: number) =>
  (await Supply.create({ name, nameKey: name.toLowerCase(), unit: "ml", minStock: 0, ...(packPriceCents ? { packPriceCents, packQty: 1000 } : {}) })).id as string;
const receta = (menuItemId: string, supplyId: string, qty: number) => Recipe.create({ menuItemId, lines: [{ supplyId, qty, onlyTakeaway: false }] });
/** Proveedor con un precio de un litro enlazado a ese insumo. */
async function oferta(supplyId: string, priceCents: number, main = true) {
  const s = await Supplier.create({ name: `Proveedor ${priceCents}`, prices: [{ product: "Producto", priceCents }] });
  const ids = { supplierId: s.id as string, priceId: s.prices[0]._id.toString() };
  await api(GESTION, `mutation($supplierId: ID!, $priceId: ID!, $supplyId: ID!, $main: Boolean!) {
    linkSupplierPrice(supplierId: $supplierId, priceId: $priceId, supplyId: $supplyId, packQty: 1000, main: $main) { id } }`, { ...ids, supplyId, main });
  return (nuevo: number) =>
    api(GESTION, `mutation($supplierId: ID!, $priceId: ID!, $input: SupplierPriceInput!) { updateSupplierPrice(supplierId: $supplierId, priceId: $priceId, input: $input) { id } }`, {
      ...ids, input: { product: "Producto", priceCents: nuevo },
    });
}
const avisos = (): Promise<any[]> =>
  api<any[]>(GESTION, `{ costAlerts { supplyName fromUnitCents toUnitCents changeIds products { name option fromCents toCents incomplete } } }`).then((a) => JSON.parse(JSON.stringify(a)));
const cuantos = () => api<number>(GESTION, `{ costAlertsCount }`);
const cambios = (): Promise<any[]> => api<any[]>(GESTION, `{ costChanges { kind affectsCost fromCents toCents fromUnitCents toUnitCents } }`).then((c) => JSON.parse(JSON.stringify(c)));

test("una subida del habitual avisa con los productos que la llevan; revisada, ya no", async () => {
  const leche = await insumo("Leche");
  await receta(carta.torta, leche, 200);
  const poner = await oferta(leche, 5000);
  assert.equal(await cuantos(), 0); // el primer precio no es una subida
  await poner(6000);
  await poner(7000);
  const [a, ...resto] = await avisos();
  assert.equal(resto.length, 0);
  assert.deepEqual([a.fromUnitCents, a.toUnitCents, a.changeIds.length], [5, 7, 2]);
  assert.deepEqual(a.products, [{ name: "Torta", option: null, fromCents: 1000, toCents: 1400, incomplete: false }]);
  assert.equal(await api(GESTION, `mutation($ids: [ID!]!) { reviewCostChanges(ids: $ids) }`, { ids: a.changeIds }), 0);
  // Desde lo revisado, no desde el principio.
  await poner(8000);
  assert.deepEqual((await avisos()).map((x) => [x.fromUnitCents, x.toUnitCents]), [[7, 8]]);
});

test("no avisa si baja, si se corrige una errata o si no es el habitual; el historial lo guarda", async () => {
  const leche = await insumo("Leche");
  const habitual = await oferta(leche, 5000);
  const otro = await oferta(leche, 5000, false);
  await otro(9000);
  await habitual(50000);
  await habitual(5000);
  await habitual(4000);
  await habitual(4000); // sin cambio: no se apunta
  assert.equal(await cuantos(), 0);
  const c = await cambios();
  assert.deepEqual(c.map((x) => [x.fromCents, x.toCents, x.affectsCost]), [[5000, 4000, true], [50000, 5000, true], [5000, 50000, true], [5000, 9000, false]]);
  assert.deepEqual([c[0].fromUnitCents, c[0].toUnitCents], [5, 4]);
});

test("tambien avisa el cambio a mano y el de proveedor habitual; el mismo coste, no", async () => {
  const azucar = await insumo("Azucar", 4000);
  const editar = (packPriceCents: number, packQty: number) =>
    api(GESTION, `mutation($id: ID!, $input: SupplyInput!) { updateSupply(id: $id, input: $input) { id } }`, {
      id: azucar, input: { name: "Azucar", unit: "ml", minStock: 0, packPriceCents, packQty },
    });
  await editar(8000, 2000);
  assert.equal((await cambios()).length, 0);
  await editar(5000, 1000);
  await oferta(azucar, 6000);
  assert.deepEqual((await cambios()).map((c) => c.kind), ["habitual", "manual"]);
  assert.deepEqual((await avisos()).map((a) => [a.fromUnitCents, a.toUnitCents]), [[4, 6]]);
});

test("si solo sube una opcion, dice cual; por una elaboracion llega al producto", async () => {
  const [entera, avena, salsa] = [await insumo("Entera", 4000), await insumo("Leche de avena"), await insumo("Salsa")];
  const cafe = (await api<any[]>(GESTION, `{ modifierGroups { options { id name } } }`))[0].options;
  await receta(carta.cafe, entera, 100);
  await OptionSupply.create(cafe.map((o: any) => ({ optionId: o.id, supplyId: o.name === "Avena" ? avena : entera })));
  await Preparation.create({ supplyId: salsa, yieldQty: 100, lines: [{ supplyId: entera, qty: 100 }] });
  await receta(carta.torta, salsa, 50);
  await (await oferta(avena, 10000))(20000);
  // 100 ml de avena, menos los 1500 del suplemento.
  assert.deepEqual((await avisos())[0].products, [{ name: "Café", option: "Avena", fromCents: -500, toCents: 500, incomplete: false }]);
  await CostChange.deleteMany({});
  await (await oferta(entera, 4000))(6000);
  assert.deepEqual((await avisos())[0].products.map((p: any) => [p.name, p.option, p.fromCents, p.toCents]).sort(), [["Café", null, 400, 600], ["Torta", null, 200, 300]]);
});

test("solo gestion lo ve y lo revisa", async () => {
  for (const q of ["{ costAlertsCount }", "{ costAlerts { supplyId } }", "{ costChanges { id } }", "mutation { reviewCostChanges(ids: []) }"]) {
    await assert.rejects(api(BARRA, q), /permiso/);
  }
});
