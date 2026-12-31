import { addDays, shiftPay, storeDayStart, storeNow } from "../users/activity";
import { StaffUser, StaffUserDoc } from "../users/model";
import { staffBonuses } from "./bonuses";
import { loadPayrollSettings } from "./model";

const MAX_DAYS = 366;

/**
 * Lo que se le debe a una persona desde su ultima paga (el dia siguiente, porque ese dia cuenta como
 * pagado) hasta ahora: las horas de sus turnos hechos y los pluses. null sin fecha de ultima paga.
 *
 * Los pluses van por mes natural: en el mes de la paga cuenta lo ganado hasta ahora menos lo que ya
 * llevaba ganado al acabar el dia de la paga. Asi, se pague cuando se pague, la suma de las pagas de
 * un mes es el plus de ese mes, con sus topes, sin pagar nada dos veces.
 */
export async function staffPayDue(member: StaffUserDoc, now = new Date()) {
  const paid = member.lastPaidDate;
  if (!paid) return null;
  const today = storeNow(now).date;
  const from = addDays(paid, 1);
  if (daysSince(paid, today) > MAX_DAYS) throw new Error("La última paga es de hace más de un año: revisa la fecha");
  // Pagado hoy: no se debe nada todavia.
  if (from > today) return { lastPaidDate: paid, workedMinutes: 0, hoursCents: member.hourlyRateCents == null ? null : 0, bonusesCents: 0 };

  const settings = await loadPayrollSettings();
  const months: string[] = [];
  for (let m = from.slice(0, 7); m <= today.slice(0, 7); m = addDays(`${m}-01`, 31).slice(0, 7)) months.push(m);
  const paidMonth = paid.slice(0, 7);
  const endOfPaidDay = new Date(storeDayStart(from).getTime() - 1);
  const [hours, already, ...earned] = await Promise.all([
    shiftPay(member, from, today, now),
    months[0] === paidMonth ? staffBonuses(member, paidMonth, settings, endOfPaidDay).then((b) => b.totalCents) : 0,
    ...months.map((m) => staffBonuses(member, m, settings, now).then((b) => b.totalCents)),
  ]);
  return {
    lastPaidDate: paid,
    workedMinutes: hours.workedMinutes,
    hoursCents: hours.payCents,
    bonusesCents: earned.reduce((sum, cents) => sum + cents, 0) - already,
  };
}

function daysSince(date: string, today: string) {
  return (Date.parse(today) - Date.parse(date)) / 86_400_000;
}

/**
 * Horas y sueldo que se debe a cada persona activa (panel «Resumen»). Sin fecha de ultima paga no se
 * sabe desde cuando se le debe: salen sus horas del mes y ningun importe.
 */
export async function staffPayOverview(now = new Date()) {
  const today = storeNow(now).date;
  const staff = await StaffUser.find({ active: { $ne: false }, shared: { $ne: true } }).sort({ name: 1 }).lean<StaffUserDoc[]>();
  const rows = await Promise.all(
    staff.map(async (member) => {
      const base = { staffId: member._id.toString(), name: member.name, avatar: member.avatar ?? null, lastPaidDate: member.lastPaidDate ?? null };
      if (!member.lastPaidDate || daysSince(member.lastPaidDate, today) > MAX_DAYS) {
        const { workedMinutes } = await shiftPay(member, `${today.slice(0, 7)}-01`, today, now);
        return { ...base, lastPaidDate: null, workedMinutes, bonusesCents: 0, owedCents: null, problem: member.lastPaidDate ? "FECHA_ANTIGUA" : "SIN_FECHA" };
      }
      const due = (await staffPayDue(member, now))!;
      const missingRate = due.hoursCents == null && due.workedMinutes > 0;
      return {
        ...base,
        workedMinutes: due.workedMinutes,
        bonusesCents: due.bonusesCents,
        owedCents: (due.hoursCents ?? 0) + due.bonusesCents,
        problem: missingRate ? "SIN_TARIFA" : null,
      };
    })
  );
  // Quien no hace turnos ni tiene nada pendiente (p. ej. gestion) no sale.
  return rows.filter((r) => r.workedMinutes || r.owedCents);
}
