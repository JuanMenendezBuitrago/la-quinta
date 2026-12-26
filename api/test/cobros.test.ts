/** Cobros, de punta a punta: lo que pide la web, con base de datos. */
import { AGUA, aLaVez, api, BARRA, CAFE, carta, cliente, cobrar, cobrarParte, deshacerParte, EMPAQUE, estado, GESTION, LECHE_AVENA, linea, modificar, pedido, rebajar, tomar, TORTA, usarLocal } from "./local";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Order } from "../src/modules/orders/model";

usarLocal();

test("guardar y pagar: el pedido nace servido, cobrado y cerrado, con los precios de la carta", async () => {
  const id = await tomar({ items: [linea(carta.cafe, 2, [carta.avena]), linea(carta.torta)], paymentMethod: "EFECTIVO", cashReceivedCents: 50_000 });
  const p = await pedido(id);
  assert.equal(p.totalCents, 2 * (CAFE + LECHE_AVENA) + TORTA);
  assert.equal(p.status, "ENTREGADO");
  assert.equal(p.paymentMethod, "EFECTIVO");
  assert.equal(p.cashReceivedCents, 50_000);
  assert.ok(p.paidAt && p.completedAt);
});

test("si lo recibido no cubre el total no se cobra ni se guarda nada", async () => {
  const antes = await Order.countDocuments();
  await assert.rejects(tomar({ items: [linea(carta.torta)], paymentMethod: "EFECTIVO", cashReceivedCents: TORTA - 1 }), /no cubre el total/);
  assert.equal(await Order.countDocuments(), antes);

  const id = await tomar({ items: [linea(carta.torta)] });
  await assert.rejects(cobrar(id, "EFECTIVO", TORTA - 1), /no cubre el total/);
  assert.equal((await pedido(id)).paidAt, undefined);
  await cobrar(id, "EFECTIVO", TORTA);
  assert.ok((await pedido(id)).paidAt);
});

test("lo recibido solo se indica en efectivo", async () => {
  const id = await tomar({ items: [linea(carta.cafe)] });
  await assert.rejects(cobrar(id, "TARJETA", 10_000), /solo se indica al cobrar en efectivo/);
});

test("un producto agotado o una cantidad imposible no entran en el pedido", async () => {
  await assert.rejects(tomar({ items: [linea(carta.agotado)] }), /no esta disponible/);
  await assert.rejects(tomar({ items: [linea(carta.cafe, 0)] }), /cantidad/i);
  await assert.rejects(tomar({ items: [linea(carta.cafe, -1)] }), /cantidad/i);
});

test("para llevar suma el empaque y no se entrega sin cobrar", async () => {
  const id = await tomar({ serviceType: "LLEVAR", items: [linea(carta.cafe)] });
  assert.equal((await pedido(id)).totalCents, CAFE + EMPAQUE);
  await assert.rejects(estado(id, "ENTREGADO"), /elige cómo se cobra/);
  assert.equal((await pedido(id)).status, "NUEVO");
  await estado(id, "ENTREGADO", "TRANSFERENCIA");
  const p = await pedido(id);
  assert.ok(p.paidAt && p.completedAt);
  assert.equal(p.paymentMethod, "TRANSFERENCIA");
});

test("en mesa, servir y cobrar van por separado y en cualquier orden; se cierra con los dos", async () => {
  const a = await tomar({ items: [linea(carta.cafe)] });
  await estado(a, "ENTREGADO");
  assert.equal((await pedido(a)).completedAt, undefined);
  await cobrar(a, "TARJETA");
  assert.ok((await pedido(a)).completedAt);

  const b = await tomar({ items: [linea(carta.cafe)] });
  await cobrar(b);
  assert.equal((await pedido(b)).completedAt, undefined);
  await estado(b, "ENTREGADO");
  assert.ok((await pedido(b)).completedAt);
});

test("no se cobra dos veces, aunque lo pidan dos tablets a la vez", async () => {
  const id = await tomar({ items: [linea(carta.cafe)] });
  assert.equal(await aLaVez([cobrar(id, "EFECTIVO"), cobrar(id, "TARJETA"), cobrar(id, "TRANSFERENCIA")]), 1);
  await assert.rejects(cobrar(id), /ya esta cobrado/);
});

test("un pedido cancelado no se cobra, y uno cerrado no se cancela", async () => {
  const a = await tomar({ items: [linea(carta.cafe)] });
  await estado(a, "CANCELADO");
  await assert.rejects(cobrar(a), /cancelado/);
  await assert.rejects(cobrarParte(a, { parts: 2 }), /cancelado/);

  const b = await tomar({ items: [linea(carta.cafe)], paymentMethod: "EFECTIVO" });
  await assert.rejects(estado(b, "CANCELADO"));
  assert.equal((await pedido(b)).status, "ENTREGADO");
});

test("cuenta dividida: se cierra con la ultima parte y suma justo el total", async () => {
  const id = await tomar({ items: [linea(carta.cafe), linea(carta.torta), linea(carta.agua)], splitPayment: true });
  await cobrarParte(id, { parts: 3 }, "EFECTIVO");
  await cobrarParte(id, { parts: 3 }, "TARJETA");
  assert.equal((await pedido(id)).paidAt, undefined);
  await cobrarParte(id, { parts: 3 }, "EFECTIVO");
  const p = await pedido(id);
  assert.ok(p.paidAt && p.completedAt);
  assert.equal(p.payments!.reduce((s, x) => s + x.amountCents, 0), CAFE + TORTA + AGUA);
  assert.deepEqual(p.payments!.map((x) => x.method), ["EFECTIVO", "TARJETA", "EFECTIVO"]);
  assert.equal(p.paymentMethod, undefined); // varios metodos: no hay uno solo que apuntar
  await assert.rejects(cobrarParte(id, { parts: 4 }), /ya esta cobrado/);
});

test("cuenta dividida: la misma parte no entra dos veces si se pulsa a la vez", async () => {
  const id = await tomar({ items: [linea(carta.cafe), linea(carta.torta)] });
  const cafe = { units: [{ lineIndex: 0, quantity: 1 }] };
  assert.equal(await aLaVez([cobrarParte(id, cafe), cobrarParte(id, cafe)]), 1);
  assert.deepEqual((await pedido(id)).payments!.map((x) => x.amountCents), [CAFE]);
});

test("con partes cobradas no se cancela, modifica, rebaja ni cobra entero hasta deshacerlas", async () => {
  const id = await tomar({ items: [linea(carta.cafe), linea(carta.torta)] });
  await cobrarParte(id, { amountCents: 4000 });
  await assert.rejects(estado(id, "CANCELADO"), /partes cobradas/);
  await assert.rejects(modificar(id, { items: [linea(carta.agua)] }), /partes cobradas/);
  await assert.rejects(rebajar(id, { discount: { percent: 10, reason: "HABITUAL" } }), /partes cobradas/);
  await assert.rejects(cobrar(id), /por partes/);

  await deshacerParte(id);
  assert.equal((await pedido(id)).payments, undefined);
  await assert.rejects(deshacerParte(id), /No hay ninguna parte/);
  await cobrar(id);
  assert.ok((await pedido(id)).paidAt);
});

test("descuentos: el tope de barra lo aplica la API, y quitarlo devuelve el total", async () => {
  const id = await tomar({ items: [linea(carta.torta), linea(carta.agua, 4)] });
  const total = TORTA + 4 * AGUA;
  await assert.rejects(rebajar(id, { discount: { percent: 50, reason: "HABITUAL" } }), /pide a gestión/);
  assert.equal((await pedido(id)).totalCents, total);
  await rebajar(id, { discount: { percent: 50, reason: "HABITUAL" } }, GESTION);
  assert.equal((await pedido(id)).totalCents, total / 2);
  await rebajar(id, {});
  assert.equal((await pedido(id)).totalCents, total);
  await cobrar(id);
  await assert.rejects(rebajar(id, { discount: { percent: 10, reason: "HABITUAL" } }, GESTION), /ya esta cobrado/);
});

test("modificar un pedido recalcula el total y su descuento", async () => {
  const discount = { percent: 10, reason: "HABITUAL" };
  const id = await tomar({ items: [linea(carta.cafe)], discount });
  await modificar(id, { items: [linea(carta.cafe), linea(carta.torta)], discount });
  assert.equal((await pedido(id)).totalCents, (CAFE + TORTA) * 0.9);
});

test("un cliente no puede cobrar, rebajar ni marcar como servido", async () => {
  const c = { cliente: await cliente() };
  const id = await tomar({ items: [linea(carta.cafe)] });
  await assert.rejects(api(c, `mutation($id: ID!) { markOrderPaid(id: $id, method: EFECTIVO) { id } }`, { id }));
  await assert.rejects(api(c, `mutation($id: ID!) { setOrderStatus(id: $id, status: ENTREGADO) { id } }`, { id }));
  await assert.rejects(rebajar(id, { discount: { percent: 10, reason: "HABITUAL" } }, c));
  await assert.rejects(tomar({ items: [linea(carta.cafe)], paymentMethod: "EFECTIVO" }, c));
  const p = await pedido(id);
  assert.deepEqual([p.status, p.paidAt, p.totalCents], ["NUEVO", undefined, CAFE]);
  await api(BARRA, `mutation($id: ID!) { markOrderPaid(id: $id, method: EFECTIVO) { id } }`, { id });
});
