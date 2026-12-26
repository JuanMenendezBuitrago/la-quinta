/** Calculos del cobro dividido y de los descuentos: sin base de datos. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Types } from "mongoose";
import { buildDiscount, buildRedemption, rebaseDiscount } from "../src/modules/orders/discount";
import { nextPartAmount } from "../src/modules/orders/split";

type Cuenta = Parameters<typeof nextPartAmount>[0];
type Parte = Parameters<typeof nextPartAmount>[1];

function cuenta(lineas: [precio: number, cantidad: number][], extra: Partial<Cuenta> = {}): Cuenta {
  const items = lineas.map(([priceCents, quantity], i) => ({ menuItemId: new Types.ObjectId(), name: `P${i}`, priceCents, quantity }));
  return { items, totalCents: lineas.reduce((s, [p, q]) => s + p * q, 0), ...extra } as Cuenta;
}

/** Cobra esas partes una tras otra; devuelve los importes y si la ultima cierra la cuenta. */
function cobrarTodo(order: Cuenta, partes: Parte[]) {
  const importes: number[] = [];
  let completa = false;
  for (const parte of partes) {
    assert.equal(completa, false, "la cuenta se dio por pagada antes de tiempo");
    const r = nextPartAmount(order, parte);
    completa = r.completes;
    importes.push(r.amountCents);
    order.split = { mode: r.mode } as Cuenta["split"];
    order.payments = [...(order.payments ?? []), { amountCents: r.amountCents, units: parte.units ?? undefined }] as Cuenta["payments"];
  }
  return { importes, completa, suma: importes.reduce((a, b) => a + b, 0) };
}

/** Numeros al azar pero siempre los mismos: si algo falla, vuelve a fallar igual. */
function azar(semilla: number) {
  return (max: number) => {
    semilla = (semilla * 48271) % 2147483647;
    return semilla % max;
  };
}

test("a partes iguales, el redondeo no pierde ni un peso", () => {
  const r = cobrarTodo(cuenta([[10_000, 1]]), [{ parts: 3 }, { parts: 3 }, { parts: 3 }]);
  assert.deepEqual(r.importes, [3333, 3334, 3333]);
  assert.equal(r.completa, true);

  const rnd = azar(7);
  for (let i = 0; i < 500; i++) {
    const total = 1000 + rnd(200_000);
    const parts = 2 + rnd(11);
    const c = cobrarTodo(cuenta([[total, 1]]), Array(parts).fill({ parts }));
    assert.equal(c.suma, total, `${total} entre ${parts}`);
    assert.equal(c.completa, true);
    assert.ok(Math.max(...c.importes) - Math.min(...c.importes) <= parts, `reparto desigual: ${c.importes}`);
  }
});

test("por productos, cada persona paga lo suyo", () => {
  const r = cobrarTodo(cuenta([[5000, 2], [8000, 1]]), [
    { units: [{ lineIndex: 0, quantity: 1 }] },
    { units: [{ lineIndex: 0, quantity: 1 }, { lineIndex: 1, quantity: 1 }] },
  ]);
  assert.deepEqual(r.importes, [5000, 13_000]);
  assert.equal(r.completa, true);
});

test("por productos, el descuento se reparte en proporcion", () => {
  // 20.000 con el 10 % de descuento: quien tomo 5.000 paga 4.500.
  const r = cobrarTodo(cuenta([[5000, 1], [15_000, 1]], { totalCents: 18_000 }), [
    { units: [{ lineIndex: 0, quantity: 1 }] },
    { units: [{ lineIndex: 1, quantity: 1 }] },
  ]);
  assert.deepEqual(r.importes, [4500, 13_500]);
});

test("por productos, la suma siempre da el total (con descuentos y empaque)", () => {
  const rnd = azar(11);
  for (let i = 0; i < 500; i++) {
    const lineas = Array.from({ length: 1 + rnd(5) }, () => [1000 + rnd(20_000), 1 + rnd(4)] as [number, number]);
    const bruto = lineas.reduce((s, [p, q]) => s + p * q, 0);
    const totalCents = Math.round(bruto * (0.6 + rnd(50) / 100));
    const partes = lineas.flatMap(([, q], lineIndex) => Array.from({ length: q }, () => ({ units: [{ lineIndex, quantity: 1 }] })));
    if (partes.length < 2) continue;
    const c = cobrarTodo(cuenta(lineas, { totalCents }), partes);
    assert.equal(c.suma, totalCents);
    assert.equal(c.completa, true);
  }
});

test("el producto gratis del canje no lo paga nadie", () => {
  const redemption = { lineIndex: 0, name: "Café", amountCents: 5000 } as unknown as Cuenta["redemption"];
  const con = () => cuenta([[5000, 2], [8000, 1]], { totalCents: 13_000, redemption });
  const r = cobrarTodo(con(), [{ units: [{ lineIndex: 0, quantity: 1 }] }, { units: [{ lineIndex: 0, quantity: 1 }, { lineIndex: 1, quantity: 1 }] }]);
  assert.deepEqual(r.importes, [5000, 8000]);
  // Quien solo se lleva la unidad gratis no puede ser una parte de 0 pesos.
  const order = con();
  cobrarTodo(order, [{ units: [{ lineIndex: 0, quantity: 1 }] }]);
  assert.throws(() => nextPartAmount(order, { units: [{ lineIndex: 0, quantity: 1 }] }), /no tiene nada que pagar/);
});

test("por cantidad libre, cierra justo al llegar al total y no deja pasarse", () => {
  const order = cuenta([[10_000, 1]]);
  assert.equal(cobrarTodo(order, [{ amountCents: 4000 }]).completa, false);
  assert.throws(() => nextPartAmount(order, { amountCents: 6001 }), /más de lo que falta/);
  assert.deepEqual(nextPartAmount(order, { amountCents: 6000 }), { amountCents: 6000, completes: true, mode: "LIBRE" });
});

test("no se puede pagar dos veces lo mismo, ni lo que no esta, ni cambiar de modo a medias", () => {
  const order = cuenta([[5000, 1], [8000, 1]]);
  assert.throws(() => nextPartAmount(order, { units: [{ lineIndex: 5, quantity: 1 }] }), /no esta en el pedido/);
  assert.throws(() => nextPartAmount(order, { units: [{ lineIndex: 0, quantity: -1 }] }), /Cantidad no valida/);
  assert.throws(() => nextPartAmount(order, {}), /Elige/);
  assert.throws(() => nextPartAmount(order, { parts: 2, amountCents: 100 }), /solo una/);
  cobrarTodo(order, [{ units: [{ lineIndex: 0, quantity: 1 }] }]);
  assert.throws(() => nextPartAmount(order, { units: [{ lineIndex: 0, quantity: 1 }] }), /ya esta pagado/);
  assert.throws(() => nextPartAmount(order, { parts: 2 }), /por productos/);
});

const barra = { id: new Types.ObjectId().toString(), role: "barra" as const };
const gestion = { ...barra, role: "gestion" as const };
const ahora = new Date();

test("descuentos: en porcentaje o en pesos, con motivo y sin pasarse del pedido", () => {
  const d = (input: object, staff: typeof barra | typeof gestion = gestion) => buildDiscount({ reason: "HABITUAL", ...input }, 20_000, staff, ahora).amountCents;
  assert.equal(d({ percent: 15 }), 3000);
  assert.equal(d({ amountCents: 2500 }), 2500);
  assert.equal(d({ percent: 100 }), 20_000);
  assert.throws(() => d({ amountCents: 20_001 }), /mayor que el pedido/);
  assert.throws(() => d({ percent: 101 }), /entre 1 y 100/);
  assert.throws(() => d({ percent: -5 }), /entre 1 y 100/);
  assert.throws(() => d({ percent: 10, amountCents: 500 }), /porcentaje o en pesos/);
  assert.throws(() => d({ percent: 10, reason: "OTRO" }), /motivo/);
  assert.throws(() => d({ percent: 10, reason: "CANJE" }), /aparte/);
});

test("descuentos: barra llega hasta el 20 %, tambien si lo pone en pesos", () => {
  const d = (input: object) => buildDiscount({ reason: "HABITUAL", ...input }, 20_000, barra, ahora).amountCents;
  assert.equal(d({ percent: 20 }), 4000);
  assert.equal(d({ amountCents: 4000 }), 4000);
  assert.throws(() => d({ percent: 21 }), /pide a gestión/);
  assert.throws(() => d({ amountCents: 4001 }), /pide a gestión/);
});

test("un descuento ya puesto se recalcula si cambia el importe", () => {
  const pct = buildDiscount({ percent: 10, reason: "HABITUAL" }, 20_000, gestion, ahora);
  assert.equal(rebaseDiscount(pct, 5000)?.amountCents, 500);
  const fijo = buildDiscount({ amountCents: 4000, reason: "HABITUAL" }, 20_000, gestion, ahora);
  assert.equal(rebaseDiscount(fijo, 3000)?.amountCents, 3000);
  assert.equal(rebaseDiscount(fijo, 0), null);
});

test("canje: sale gratis la linea elegida o la mas barata, y solo el producto de la recompensa si lo hay", () => {
  const lineas = [8000, 0, 5000].map((priceCents, i) => ({ name: `P${i}`, priceCents, menuItemId: new Types.ObjectId() }));
  const canje = (input: object, reward: { id: string; name: string } | null = null) => buildRedemption(input, lineas, barra, ahora, reward);
  assert.deepEqual([canje({}).lineIndex, canje({}).amountCents], [2, 5000]);
  assert.equal(canje({ lineIndex: 0 }).amountCents, 8000);
  assert.throws(() => canje({ lineIndex: 1 }), /ya es gratis/);
  assert.throws(() => canje({ lineIndex: 9 }), /Elige el producto/);
  const reward = { id: lineas[0].menuItemId.toString(), name: "P0" };
  assert.equal(canje({}, reward).lineIndex, 0);
  assert.throws(() => canje({ lineIndex: 2 }, reward), /elige esa línea/);
});
