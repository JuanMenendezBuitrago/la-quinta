import { loadPayrollSettings } from "../payroll/model";
import { staffBonuses } from "../payroll/bonuses";
import { getOpeningHours } from "../settings/resolvers";
import { addDays, minutesOf, shiftPay, storeDayStart } from "../users/activity";
import { StaffUser, StaffUserDoc } from "../users/model";
import { monthlyCents, OperatingCost, OperatingCostDoc } from "./model";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

/**
 * Sueldos de un mes: horas de los turnos (con sus extras) y pluses de cada persona. Se calcula como
 * si el mes ya hubiera acabado, para que en el que esta en curso cuenten tambien los turnos programados.
 * Las cuentas desactivadas no cuentan, tampoco en los meses en que trabajaron.
 */
async function wagesOf(month: string, last: string) {
  const monthEnd = storeDayStart(addDays(last, 1));
  const [staff, settings] = await Promise.all([
    StaffUser.find({ active: { $ne: false }, shared: { $ne: true } }).sort({ name: 1 }).lean<StaffUserDoc[]>(),
    loadPayrollSettings(),
  ]);
  const rows = await Promise.all(
    staff.map(async (member) => {
      const [hours, bonuses] = await Promise.all([
        shiftPay(member, `${month}-01`, last, monthEnd),
        staffBonuses(member, month, settings, monthEnd),
      ]);
      return {
        staffId: member._id.toString(),
        name: member.name,
        avatar: member.avatar ?? null,
        minutes: hours.workedMinutes,
        hoursCents: hours.payCents ?? 0,
        bonusesCents: bonuses.totalCents,
        totalCents: (hours.payCents ?? 0) + bonuses.totalCents,
        // Con turnos pero sin tarifa por hora: su sueldo no se puede sumar.
        missingRate: hours.workedMinutes > 0 && hours.payCents == null,
      };
    })
  );
  return rows.filter((r) => r.minutes || r.totalCents);
}

/** Gastos fijos y sueldos de un mes ("YYYY-MM"), y lo que suponen por dia y por hora de apertura. */
export async function operatingSummary(month: string) {
  if (!MONTH_PATTERN.test(month)) throw new Error("El mes debe tener el formato AAAA-MM");
  const [y, m] = month.split("-").map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const [docs, wages, hours] = await Promise.all([
    OperatingCost.find().lean<OperatingCostDoc[]>(),
    wagesOf(month, `${month}-${daysInMonth}`),
    getOpeningHours(),
  ]);
  const costs = docs
    .map((d) => ({ id: d._id.toString(), name: d.name, category: d.category, amountCents: d.amountCents, frequency: d.frequency, monthlyCents: monthlyCents(d) }))
    .sort((a, b) => b.monthlyCents - a.monthlyCents || a.name.localeCompare(b.name, "es"));

  let openDays = 0;
  let openMinutes = 0;
  for (let d = 1; d <= daysInMonth; d++) {
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7; // 1 = lunes
    const day = hours.find((h) => h.weekday === weekday);
    if (!day) continue;
    openDays += 1;
    openMinutes += minutesOf(day.close) - minutesOf(day.open);
  }
  const fixedCents = costs.reduce((sum, c) => sum + c.monthlyCents, 0);
  const wagesCents = wages.reduce((sum, w) => sum + w.totalCents, 0);
  const totalCents = fixedCents + wagesCents;
  return {
    month,
    costs,
    wages,
    fixedCents,
    wagesCents,
    totalCents,
    openDays,
    openMinutes,
    perDayCents: openDays ? Math.round(totalCents / openDays) : null,
    perHourCents: openMinutes ? Math.round((totalCents * 60) / openMinutes) : null,
  };
}
