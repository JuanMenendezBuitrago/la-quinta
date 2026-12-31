/** Resumen de gestion: lo que se debe al personal y altas de clientes. */
import { api, BARRA, cliente, GESTION, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { addDays, storeDayStart, storeNow } from "../src/modules/users/activity";
import { StaffUser, User } from "../src/modules/users/model";
import { Shift } from "../src/modules/shifts/model";
import { staffPayOverview } from "../src/modules/payroll/due";

usarLocal();
beforeEach(() => Promise.all([StaffUser.deleteMany({}), Shift.deleteMany({}), User.deleteMany({})]));

const persona = async (name: string, extra = {}) =>
  StaffUser.create({ name, email: `${name}@example.test`, passwordHash: "x", role: "barra", createdAt: new Date("2027-01-01T12:00:00Z"), ...extra });

test("lo debido por persona; avisa de lo que falta y no salen desactivadas, compartidas ni quien no tiene nada", async () => {
  const ahora = new Date(storeDayStart("2027-03-20").getTime() + 20 * 3_600_000);
  const con = { hourlyRateCents: 10_000, lastPaidDate: "2027-03-10" };
  const lista = [
    await persona("Ana", con),
    await persona("Beto", { hourlyRateCents: 10_000 }),
    await persona("Caro", { lastPaidDate: "2027-03-10" }),
    await persona("Dani", { ...con, lastPaidDate: "2025-01-01" }),
    await persona("Ex", { ...con, active: false }),
    await persona("Caja", { ...con, shared: true }),
  ];
  await persona("SinTurnos", con);
  // Uno ya pagado, uno por pagar y uno que aun no ha hecho (5 h cada uno).
  for (const p of lista) for (const date of ["2027-03-10", "2027-03-15", "2027-03-25"]) await Shift.create({ staffId: p._id, date, start: "09:00", end: "14:00", updatedByName: "x" });
  assert.deepEqual((await staffPayOverview(ahora)).map((r) => [r.name, r.workedMinutes, r.owedCents, r.problem]), [
    ["Ana", 300, 50_000, null],
    ["Beto", 600, null, "SIN_FECHA"],
    ["Caro", 300, 0, "SIN_TARIFA"],
    ["Dani", 600, null, "FECHA_ANTIGUA"],
  ]);
});

test("altas por dia en hora de la tienda, con el total; sin eliminadas ni de prueba", async () => {
  const hoy = storeNow(new Date()).date;
  const alta = async (date: string, horas: number, extra = {}) =>
    User.updateOne({ _id: await cliente() }, { $set: { createdAt: new Date(storeDayStart(date).getTime() + horas * 3_600_000), ...extra } });
  await alta(addDays(hoy, -40), 10);
  await alta(addDays(hoy, -2), 0);
  await alta(addDays(hoy, -2), 23.9); // en UTC ya es el dia siguiente
  await alta(hoy, 0);
  await alta(hoy, 0, { isTest: true });
  await alta(hoy, 0, { deletedAt: new Date() });
  const dias = await api<any[]>(GESTION, `{ customerSignups(days: 3) { date count total } }`);
  assert.deepEqual(dias.map((d) => [d.date, d.count, d.total]), [[addDays(hoy, -2), 2, 3], [addDays(hoy, -1), 0, 3], [hoy, 1, 4]]);
  assert.equal((await api<any[]>(GESTION, `{ customerSignups { date } }`)).length, 30);
});

test("solo lo ve gestion", async () => {
  await assert.rejects(api(BARRA, `{ staffPayOverview { name } }`), /permiso/);
  await assert.rejects(api(BARRA, `{ customerSignups { date } }`), /permiso/);
});
