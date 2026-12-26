/** Sellos y canjes, de punta a punta: lo que pide la web, con base de datos. */
import { aLaVez, api, BARRA, CAFE, carta, cliente, cobrar, codigoDeCanje, configurar, estado, linea, modificar, pedido, rebajar, saldo, tomar, TORTA, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Types } from "mongoose";
import { stampsFromLedger } from "../src/modules/loyalty/card";
import { LoyaltyTransaction } from "../src/modules/loyalty/model";
import { awardPhotoStamp } from "../src/modules/loyalty/redemption";
import { Order } from "../src/modules/orders/model";

usarLocal();
beforeEach(() => configurar({}));

const pagado = (customerId: string | null, items: unknown[], extra = {}) => tomar({ customerId, items, paymentMethod: "EFECTIVO", ...extra });
const ajustar = (customerId: string, stamps: number, note = "prueba") =>
  api(BARRA, `mutation($customerId: ID!, $stamps: Int!, $note: String!) { adjustCustomerStamps(customerId: $customerId, stamps: $stamps, note: $note) { balance } }`, { customerId, stamps, note });

test("un sello por producto, contando las unidades", async () => {
  const c = await cliente();
  await pagado(c, [linea(carta.cafe, 2), linea(carta.torta)]);
  assert.equal(await saldo(c), 3);
});

test("con categorias elegidas, solo suman sus productos", async () => {
  await configurar({ stampsCategoryIds: [carta.bebidas] });
  const c = await cliente();
  await pagado(c, [linea(carta.cafe, 2), linea(carta.torta, 3)]);
  assert.equal(await saldo(c), 2);
});

test("por pedido, siempre los mismos sellos", async () => {
  await configurar({ stampsMode: "PEDIDO", stampsPerOrder: 2 });
  const c = await cliente();
  await pagado(c, [linea(carta.cafe, 5)]);
  assert.equal(await saldo(c), 2);
});

test("por importe, cuenta lo pagado en productos, sin empaque ni descuento", async () => {
  await configurar({ stampsMode: "IMPORTE", stampsAmountCents: 10_000 });
  const c = await cliente();
  await pagado(c, [linea(carta.cafe, 4)]); // 20.000
  assert.equal(await saldo(c), 2);
  await pagado(c, [linea(carta.cafe, 4)], { discount: { percent: 10, reason: "HABITUAL" } }); // 18.000
  assert.equal(await saldo(c), 3);
  // Un sello cada 8.500: la torta (8.000) no llega; con los 1.000 del empaque llegaria, y no debe contar.
  await configurar({ stampsMode: "IMPORTE", stampsAmountCents: TORTA + 500 });
  await pagado(c, [linea(carta.torta)], { serviceType: "LLEVAR" });
  assert.equal(await saldo(c), 3);
});

test("en mesa no se suman hasta cobrar, y solo una vez aunque se sirva y se cobre a la vez", async () => {
  const c = await cliente();
  const a = await tomar({ customerId: c, items: [linea(carta.cafe)] });
  await estado(a, "ENTREGADO");
  assert.equal(await saldo(c), 0);
  await cobrar(a);
  assert.equal(await saldo(c), 1);

  const b = await tomar({ customerId: c, items: [linea(carta.cafe)] });
  assert.equal(await aLaVez([estado(b, "ENTREGADO"), cobrar(b)]), 2);
  assert.equal(await saldo(c), 2);
});

test("sin cliente no hay sellos; si se asocia antes de cobrar, son suyos", async () => {
  const antes = await LoyaltyTransaction.countDocuments();
  await pagado(null, [linea(carta.cafe)]);
  const c = await cliente();
  assert.equal(await saldo(c), 0);
  assert.equal(await LoyaltyTransaction.countDocuments(), antes);

  const id = await tomar({ items: [linea(carta.cafe)], splitPayment: true });
  await api(BARRA, `mutation($id: ID!, $c: ID!) { assignOrderCustomer(orderId: $id, customerId: $c) { id } }`, { id, c });
  await cobrar(id);
  assert.equal(await saldo(c), 1);
});

test("la tarjeta se llena y no pasa de ahi", async () => {
  const c = await cliente(8);
  await pagado(c, [linea(carta.cafe, 5)]);
  assert.equal(await saldo(c), 10);
  await pagado(c, [linea(carta.cafe)]);
  assert.equal(await saldo(c), 10);
});

test("la tarjeta no pasa de llena aunque todo llegue a la vez: pedidos, ajustes y fotos", async () => {
  const pedidos = await cliente(9);
  await Promise.all([1, 2, 3, 4].map(() => pagado(pedidos, [linea(carta.cafe)])));
  assert.equal(await saldo(pedidos), 10);

  const ajustes = await cliente(9);
  assert.equal(await aLaVez([1, 2, 3].map(() => ajustar(ajustes, 1))), 1);
  assert.equal(await saldo(ajustes), 10);

  const fotos = await cliente(9);
  const orderId = await tomar({ customerId: fotos, items: [linea(carta.cafe)] });
  const foto = () => awardPhotoStamp(fotos, orderId, { id: carta.cafe, name: "Café" }, new Types.ObjectId().toString());
  assert.deepEqual((await Promise.all([foto(), foto(), foto()])).filter(Boolean), [true]);
  assert.equal(await saldo(fotos), 10);
});

test("canje: un producto gratis, resta la tarjeta y ese producto no da sello", async () => {
  const c = await cliente(10);
  const code = await codigoDeCanje(c);
  const id = await pagado(c, [linea(carta.cafe), linea(carta.torta)], { redemption: { lineIndex: 0, code } });
  const p = await pedido(id);
  assert.equal(p.totalCents, TORTA);
  assert.equal(p.redemption?.amountCents, CAFE);
  assert.equal(await saldo(c), 1); // 10 - 10 + el de la torta
});

test("canje: sin sellos, sin cliente o sin codigo no hay canje ni se guarda el pedido", async () => {
  const antes = await Order.countDocuments();
  const items = [linea(carta.cafe)];
  await assert.rejects(pagado(null, items, { redemption: { code: "123456" } }), /identifica antes al cliente/);
  const pocos = await cliente(9);
  await assert.rejects(codigoDeCanje(pocos), /9 de 10 sellos/);
  await assert.rejects(pagado(pocos, items, { redemption: { code: "123456" } }), /9 de 10 sellos/);
  const c = await cliente(10);
  await assert.rejects(pagado(c, items, { redemption: {} }), /código de canje/);
  await assert.rejects(pagado(c, items, { redemption: { code: "123456" } }), /caducado o ya se usó/);
  assert.equal(await Order.countDocuments(), antes);
  assert.equal(await saldo(c), 10);
});

test("canje: el codigo se anula a los cinco fallos", async () => {
  const c = await cliente(10);
  const code = await codigoDeCanje(c);
  const malo = code === "000000" ? "111111" : "000000";
  const probar = (x: string) => api(BARRA, `mutation($c: ID!, $x: String!) { checkRedeemCode(customerId: $c, code: $x) }`, { c, x });
  for (let quedan = 4; quedan > 0; quedan--) await assert.rejects(probar(malo), new RegExp(`quedan ${quedan} `));
  await assert.rejects(probar(malo), /Demasiados intentos/);
  await assert.rejects(probar(code), /caducado o ya se usó/);
});

test("canje: el codigo es de un solo uso", async () => {
  const c = await cliente(20);
  const code = await codigoDeCanje(c);
  await pagado(c, [linea(carta.cafe)], { redemption: { code } });
  await assert.rejects(pagado(c, [linea(carta.cafe)], { redemption: { code } }), /caducado o ya se usó/);
  assert.equal(await saldo(c), 10);
});

test("canje: dos tablets a la vez con la misma tarjeta, solo una lo consigue", async () => {
  const c = await cliente(10);
  const code = await codigoDeCanje(c);
  const intento = () => tomar({ customerId: c, items: [linea(carta.cafe)], redemption: { code } });
  assert.equal(await aLaVez([intento(), intento(), intento()]), 1);
  assert.equal(await saldo(c), 0);
  assert.equal(await Order.countDocuments({ customerId: c }), 1);
});

test("canje: al cancelar el pedido o quitarlo vuelven los sellos, una sola vez", async () => {
  const c = await cliente(10);
  const a = await tomar({ customerId: c, items: [linea(carta.cafe)], redemption: { code: await codigoDeCanje(c) } });
  assert.equal(await saldo(c), 0);
  await estado(a, "CANCELADO");
  assert.equal(await saldo(c), 10);
  await assert.rejects(estado(a, "CANCELADO"));
  assert.equal(await saldo(c), 10);

  const b = await tomar({ customerId: c, items: [linea(carta.cafe), linea(carta.torta)] });
  await rebajar(b, { redemption: { lineIndex: 1, code: await codigoDeCanje(c) } });
  assert.deepEqual([(await pedido(b)).totalCents, await saldo(c)], [CAFE, 0]);
  await rebajar(b, {});
  assert.deepEqual([(await pedido(b)).totalCents, await saldo(c)], [CAFE + TORTA, 10]);
});

test("canje: si el pedido pasa a otro cliente, cada uno queda con lo suyo", async () => {
  const [ana, luis] = [await cliente(10), await cliente(10)];
  const items = [linea(carta.cafe)];
  const id = await tomar({ customerId: ana, items, redemption: { lineIndex: 0, code: await codigoDeCanje(ana) } });
  await modificar(id, { customerId: luis, items, redemption: { lineIndex: 0, code: await codigoDeCanje(luis) } });
  assert.deepEqual([await saldo(ana), await saldo(luis)], [10, 0]);
});

test("canje: con producto de recompensa fijado, solo vale ese", async () => {
  await configurar({ rewardMenuItemId: carta.cafe });
  const c = await cliente(10);
  const code = await codigoDeCanje(c);
  await assert.rejects(pagado(c, [linea(carta.torta)], { redemption: { code } }), /es un Café/);
  const id = await pagado(c, [linea(carta.torta), linea(carta.cafe)], { redemption: { code } });
  assert.equal((await pedido(id)).totalCents, TORTA);
});

test("ajustes a mano: con motivo, sin dejar la tarjeta en negativo ni pasarla de llena", async () => {
  const c = await cliente(8);
  await assert.rejects(ajustar(c, 1, "  "), /motivo/);
  await assert.rejects(ajustar(c, -9), /no se le pueden restar/);
  await assert.rejects(ajustar(c, 3), /solo caben 2/);
  await ajustar(c, 2);
  await assert.rejects(ajustar(c, 1), /está llena/);
  await ajustar(c, -10);
  assert.equal(await saldo(c), 0);
  await assert.rejects(api({ cliente: c }, `mutation($c: ID!) { adjustCustomerStamps(customerId: $c, stamps: 5, note: "yo") { balance } }`, { c }));
});

test("la tarjeta dice de donde viene cada sello, y el canje gasta los mas antiguos", () => {
  const dia = (d: number) => new Date(2026, 0, d);
  const sellos = stampsFromLedger([
    { stamps: -2, reason: "canje", createdAt: dia(3) },
    { stamps: 2, reason: "pedido", createdAt: dia(1), items: [{ name: "Café", stamps: 2 }] },
    { stamps: 1, reason: "foto", createdAt: dia(2), items: [{ name: "Torta", stamps: 1 }] },
    { stamps: 1, reason: "ajuste", createdAt: dia(4), note: "cortesía" },
  ]);
  assert.deepEqual(sellos.map((s) => [s.source, s.productName]), [["foto", "Torta"], ["ajuste", null]]);
});
