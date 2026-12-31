import { addDays, shiftPay, storeDayStart, storeNow } from "../users/activity";
import { StaffUserDoc } from "../users/model";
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
  if ((Date.parse(today) - Date.parse(paid)) / 86_400_000 > MAX_DAYS) throw new Error("La última paga es de hace más de un año: revisa la fecha");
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
