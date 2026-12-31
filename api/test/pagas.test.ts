/** Ultima paga del personal: que turnos salen como pagados y quien lo ve. */
import { api, BARRA, GESTION, staffIds, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addDays, storeDayStart, storeNow } from "../src/modules/users/activity";
import { StaffUser } from "../src/modules/users/model";
import { Shift } from "../src/modules/shifts/model";
import { CashClosing } from "../src/modules/cash/model";
import { staffPayDue } from "../src/modules/payroll/due";
import { PayrollSettings } from "../src/modules/payroll/model";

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

// ---------- Lo que se debe desde la ultima paga ----------
const COP = { skillsBonusCents: 100_000, seniorityBonusPerMonthCents: 10_000, seniorityBonusCapCents: null, dailyGoalCents: 1000, goalBonusPerPeriodCents: 7_000, goalBonusCapCents: 10_000, mediaBonusPerItemCents: 5_000, mediaBonusCapCents: null };
async function preparar() {
  const settings = await PayrollSettings.findOneAndUpdate({}, { $set: { ...COP, skills: [{ name: "Horneado" }] } }, { upsert: true, new: true });
  await CashClosing.deleteMany({});
  return persona("ana@example.test", { hourlyRateCents: 10_000, hireDate: "2027-01-20", skillIds: [settings!.skills[0]._id] });
}
const cierre = (date: string) =>
  CashClosing.collection.insertOne({ periodStart: new Date(storeDayStart(date).getTime() + 8 * 3_600_000), periodEnd: new Date(storeDayStart(date).getTime() + 20 * 3_600_000), totalCents: 5000 } as any);
const debido = async (id: string, lastPaidDate: string, ahora: string) => {
  const r = await staffPayDue({ ...(await StaffUser.findById(id).lean())!, lastPaidDate }, new Date(storeDayStart(ahora).getTime() + 21 * 3_600_000));
  return [r!.hoursCents, r!.bonusesCents];
};

test("lo debido: horas desde el dia siguiente a la paga y pluses que aun no se habian ganado", async () => {
  const id = await preparar();
  for (const d of ["2027-03-10", "2027-03-15", "2027-03-22"]) {
    await turno(id, d); // 5 h
    await cierre(d);
  }
  // Pagado hasta febrero: marzo entero. 100.000 habilidades + 2 meses + objetivos con tope (3 x 7.000 -> 10.000).
  assert.deepEqual(await debido(id, "2027-02-28", "2027-03-25"), [150_000, 130_000]);
  // Pagado el 15: quedan un turno, el mes de antiguedad que cumple el 20 y nada de objetivos (ya en el tope).
  assert.deepEqual(await debido(id, "2027-03-15", "2027-03-25"), [50_000, 10_000]);
  // Pagado el 10: 3.000 de objetivos hasta el tope. Con lo de la primera paga suma lo mismo que el mes.
  assert.deepEqual(await debido(id, "2027-02-28", "2027-03-10"), [50_000, 117_000]);
  assert.deepEqual(await debido(id, "2027-03-10", "2027-03-25"), [100_000, 13_000]);
  // Pagado hoy, nada; al cambiar de mes, los pluses del nuevo.
  assert.deepEqual(await debido(id, "2027-03-25", "2027-03-25"), [0, 0]);
  assert.deepEqual(await debido(id, "2027-03-25", "2027-04-01"), [0, 120_000]);
  await assert.rejects(debido(id, "2025-01-01", "2027-03-25"), /más de un año/);
});

test("lo debido: solo gestion; sin fecha no se calcula y sin tarifa se avisa", async () => {
  const id = await persona("a@example.test");
  const pedir = (quien: Parameters<typeof api>[0]) => api(quien, `query($id: ID!) { staffPayDue(staffId: $id) { lastPaidDate workedMinutes hoursCents bonusesCents } }`, { id });
  await assert.rejects(pedir(BARRA), /permiso/);
  assert.equal(await pedir(GESTION), null);
  await StaffUser.updateOne({ _id: id }, { lastPaidDate: addDays(hoy(), -2) });
  await turno(id, addDays(hoy(), -1));
  const r = await pedir(GESTION);
  assert.equal(r.workedMinutes, 300);
  assert.equal(r.hoursCents, null);
});
