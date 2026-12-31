/** Gastos operativos: gastos fijos al mes, sueldos de los turnos y reparto por dia de apertura. */
import { api, BARRA, configurar, GESTION, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { Types } from "mongoose";
import { OperatingCost } from "../src/modules/operating/model";
import { Shift } from "../src/modules/shifts/model";
import { StaffUser } from "../src/modules/users/model";

usarLocal();
beforeEach(async () => {
  await Promise.all([OperatingCost.deleteMany({}), Shift.deleteMany({}), StaffUser.deleteMany({})]);
  // Solo abre los lunes: en febrero de 2027 hay cuatro.
  await configurar({ openingHours: [{ weekday: 1, open: "09:00", close: "19:00" }] });
});

const MES = "2027-02"; // futuro: los turnos programados tambien cuentan
const resumen = (quien: Parameters<typeof api>[0] = GESTION) =>
  api(quien, `query($m: String!) { operatingSummary(month: $m) {
    costs { id name monthlyCents } wages { name minutes hoursCents bonusesCents missingRate } fixedCents wagesCents totalCents openDays openMinutes perDayCents perHourCents } }`, { m: MES });
const guardar = (cambios = {}, id?: string, quien: Parameters<typeof api>[0] = GESTION) =>
  api(quien, `mutation($id: ID, $input: OperatingCostInput!) { saveOperatingCost(id: $id, input: $input) }`, {
    id, input: { name: "Alquiler", category: "ALQUILER", amountCents: 2_000_000, frequency: "MES", ...cambios },
  });
const persona = async (name: string, extra = {}) =>
  StaffUser.create({ name, email: `${name}@example.test`, passwordHash: "x", role: "barra", ...extra });
const turno = (staffId: Types.ObjectId, date: string, start: string, end: string) => Shift.create({ staffId, date, start, end, updatedByName: "x" });

test("cada gasto fijo cuenta lo que supone al mes, se pague cuando se pague", async () => {
  await guardar();
  await guardar({ name: "Luz", category: "SERVICIOS", amountCents: 300_000, frequency: "BIMESTRE" });
  await guardar({ name: "Aseo", category: "OTROS", amountCents: 30_000, frequency: "SEMANA" });
  await guardar({ name: "Licencia", category: "IMPUESTOS", amountCents: 1_200_000, frequency: "ANUAL" });
  const r = await resumen();
  assert.deepEqual(r.costs.map((c: any) => [c.name, c.monthlyCents]), [["Alquiler", 2_000_000], ["Luz", 150_000], ["Aseo", 130_000], ["Licencia", 100_000]]);
  assert.equal(r.fixedCents, 2_380_000);
  assert.equal(r.openDays, 4);
  assert.equal(r.perDayCents, 595_000);
  assert.equal(r.perHourCents, 59_500);
});

test("los sueldos salen de los turnos del mes, con las extra; sin tarifa, avisa", async () => {
  const ana = await persona("Ana", { hourlyRateCents: 10_000, overtimeRateCents: 20_000, weeklyHours: 8 });
  const beto = await persona("Beto");
  await persona("Compartida", { shared: true, hourlyRateCents: 10_000 });
  const ida = await persona("Ida", { active: false, hourlyRateCents: 10_000 });
  await turno(ida._id, "2027-02-08", "09:00", "10:00"); // desactivada: no cuenta
  await persona("SinTurnos", { hourlyRateCents: 10_000 });
  await turno(ana._id, "2027-02-01", "09:00", "19:00"); // 8 normales y 2 extra
  await turno(ana._id, "2027-03-01", "09:00", "19:00"); // otro mes
  await turno(beto._id, "2027-02-08", "09:00", "10:00");
  const r = await resumen();
  assert.deepEqual(JSON.parse(JSON.stringify(r.wages)), [
    { name: "Ana", minutes: 600, hoursCents: 120_000, bonusesCents: 0, missingRate: false },
    { name: "Beto", minutes: 60, hoursCents: 0, bonusesCents: 0, missingRate: true },
  ]);
  assert.equal(r.totalCents, 120_000);
});

test("solo gestion lo ve y lo cambia; se edita, se borra y se valida", async () => {
  await assert.rejects(resumen(BARRA), /permiso/);
  await assert.rejects(guardar({}, undefined, BARRA), /permiso/);
  await assert.rejects(guardar({ name: " " }), /nombre/);
  await assert.rejects(guardar({ amountCents: 0 }), /Importe/);
  await guardar();
  const { id } = (await resumen()).costs[0];
  await guardar({ amountCents: 2_500_000 }, id);
  assert.equal((await resumen()).fixedCents, 2_500_000);
  const borrar = (quien: Parameters<typeof api>[0]) => api(quien, `mutation($id: ID!) { deleteOperatingCost(id: $id) }`, { id });
  await assert.rejects(borrar(BARRA), /permiso/);
  await borrar(GESTION);
  assert.equal((await resumen()).costs.length, 0);
});
