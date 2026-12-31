/** Ultima paga del personal: que turnos salen como pagados y quien lo ve. */
import { api, BARRA, GESTION, staffIds, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addDays, storeNow } from "../src/modules/users/activity";
import { StaffUser } from "../src/modules/users/model";
import { Shift } from "../src/modules/shifts/model";

usarLocal();
beforeEach(async () => {
  await Shift.deleteMany({});
  await StaffUser.deleteMany({});
});

const hoy = () => storeNow(new Date()).date;
const persona = async (email: string, extra = {}) =>
  (await StaffUser.create({ name: email, email, passwordHash: "x", role: "barra", ...extra })).id as string;
const turno = (staffId: string, date: string) => Shift.create({ staffId, date, start: "09:00", end: "14:00", updatedByName: "x" });
const pagar = (id: string, lastPaidDate: string | null, quien: Parameters<typeof api>[0] = GESTION) =>
  api(quien, `mutation($id: ID!, $d: String) { setStaffPay(id: $id, lastPaidDate: $d) { pay { lastPaidDate hourlyRateCents } } }`, { id, d: lastPaidDate });
const pagados = async (quien: Parameters<typeof api>[0] = GESTION) =>
  (await api<any[]>(quien, `query($f: String!, $t: String!) { shifts(from: $f, to: $t) { paid } }`, { f: addDays(hoy(), -5), t: hoy() })).map((s) => s.paid);

test("pagados los turnos hasta la fecha de la paga, incluido ese dia; al quitarla, ninguno", async () => {
  const id = await persona("a@example.test", { hourlyRateCents: 9000 });
  for (const d of [-3, -2, -1]) await turno(id, addDays(hoy(), d));
  assert.deepEqual(await pagados(), [false, false, false]);
  const { pay } = await pagar(id, addDays(hoy(), -2));
  assert.equal(pay.lastPaidDate, addDays(hoy(), -2));
  assert.equal(pay.hourlyRateCents, 9000);
  assert.deepEqual(await pagados(), [true, true, false]);
  await api(GESTION, `mutation($id: ID!) { setStaffPay(id: $id, weeklyHours: 40) { id } }`, { id });
  assert.deepEqual(await pagados(), [true, true, false], "sin enviarla, no cambia");
  await pagar(id, null);
  assert.deepEqual(await pagados(), [false, false, false]);
});

test("solo la pone gestion, y ni futura ni imposible", async () => {
  const id = await persona("a@example.test");
  await assert.rejects(pagar(id, hoy(), BARRA), /permiso/);
  await assert.rejects(pagar(id, addDays(hoy(), 1)), /futura/);
  await assert.rejects(pagar(id, "2026-02-30"), /válida/);
});

test("barra solo sabe si estan pagados sus propios turnos", async () => {
  const yo = staffIds.barra;
  await persona("yo@example.test", { _id: yo, lastPaidDate: hoy() });
  const otra = await persona("otra@example.test", { lastPaidDate: hoy() });
  await turno(yo, addDays(hoy(), -2));
  await turno(otra, addDays(hoy(), -1));
  assert.deepEqual(await pagados(BARRA), [true, null]);
});
