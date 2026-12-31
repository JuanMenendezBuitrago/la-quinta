import { CashClosing } from "../cash/model";
import { CustomerPhoto } from "../photos/model";
import { Shift } from "../shifts/model";
import { StaffUserDoc } from "../users/model";
import { addDays, minutesOf, storeDayStart, storeNow } from "../users/activity";
import { DEFAULT_MEDIA_BONUS_CENTS, PayrollSettingsDoc } from "./model";

const MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
}

function lastDayOf(month: string) {
  return addDays(`${nextMonth(month)}-01`, -1);
}

/** Meses cumplidos de `from` a `to` ("YYYY-MM-DD"): del 15 de enero al 14 de marzo, 1; al 15, 2. */
export function monthsBetween(from: string, to: string) {
  if (to < from) return 0;
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return Math.max(0, (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0));
}

function capped(amount: number, cap: number | null | undefined) {
  return cap == null ? { amountCents: amount, capped: false } : { amountCents: Math.min(amount, cap), capped: amount > cap };
}

/** Instante en que empieza un turno o acaba ("YYYY-MM-DD" + "HH:mm" en hora de la tienda). */
function shiftInstant(date: string, hhmm: string) {
  return storeDayStart(date).getTime() + minutesOf(hhmm) * 60_000;
}

/**
 * Pluses de una persona del personal en un mes natural ("YYYY-MM", en hora de la tienda). Se
 * calculan con la configuracion vigente, tambien para meses pasados. Solo el de objetivos depende de
 * los turnos (cuenta los periodos de caja en los que tuvo turno); habilidades, antiguedad y fotos se
 * cobran aunque ese mes no trabajara (decidido por el dueño el 2026-12-10).
 */
export async function staffBonuses(member: StaffUserDoc, month: string, settings: PayrollSettingsDoc, now = new Date()) {
  if (!MONTH_PATTERN.test(month)) throw new Error("El mes debe tener el formato AAAA-MM");
  const today = storeNow(now);
  const first = `${month}-01`;
  const last = lastDayOf(month);
  // Hasta hoy si es el mes en curso.
  const until = today.date < last ? today.date : last;

  const monthShifts = await Shift.find({ staffId: member._id, date: { $gte: first, $lte: until } }).lean();
  const doneShifts = monthShifts.filter((s) => s.date < today.date || (s.date === today.date && s.end <= today.time));
  const worked = doneShifts.length > 0;

  // Meses enteros antes de su fecha de ingreso (o del alta de la cuenta): todavia no trabajaba aqui.
  const hireDate = member.hireDate ?? storeNow(member.createdAt).date;
  // Cuenta desactivada: sin pluses (salvo objetivos, que van por turnos) en los meses enteros despues
  // del mes en que se desactivo. Las desactivadas antes de guardarse la fecha: hasta su ultimo turno.
  let leftMonth: string | null = null;
  if (member.active === false) {
    if (member.deactivatedAt) leftMonth = storeNow(member.deactivatedAt).date.slice(0, 7);
    else {
      const lastShift = await Shift.findOne({ staffId: member._id }).sort({ date: -1 }).select("date").lean();
      leftMonth = lastShift ? lastShift.date.slice(0, 7) : "0000-00";
    }
  }
  const employed = hireDate <= last && (leftMonth == null || month <= leftMonth);

  // ---------- Habilidades: todas o nada ----------
  const skillIds = new Set((member.skillIds ?? []).map((id) => id.toString()));
  const missing = settings.skills.filter((s) => !skillIds.has(s._id.toString())).map((s) => s.name);
  const allSkills = settings.skills.length > 0 && missing.length === 0;
  const skills = {
    total: settings.skills.length,
    have: settings.skills.length - missing.length,
    missing,
    earned: employed && allSkills,
    amountCents: employed && allSkills ? settings.skillsBonusCents : 0,
  };

  // ---------- Antiguedad: por mes cumplido, con tope ----------
  const months = monthsBetween(hireDate, until);
  const seniority = {
    hireDate,
    hireDateSet: !!member.hireDate,
    months,
    ...(employed ? capped(months * settings.seniorityBonusPerMonthCents, settings.seniorityBonusCapCents) : { amountCents: 0, capped: false }),
  };

  // ---------- Objetivos: por periodo de caja que llega al objetivo y en el que tuvo turno ----------
  // Cuentan los periodos cerrados dentro del mes (por la hora del cierre). Un periodo de varios dias
  // (un dia sin cerrar caja) cuenta una sola vez. Lo vendido es lo cobrado del cierre (totalCents,
  // ya sin rebajas; no hay propinas en la caja).
  // Hasta `now`, por si se pregunta por lo ganado a una fecha pasada (ver due.ts).
  const monthEnd = storeDayStart(`${nextMonth(month)}-01`);
  const monthRange = { $gte: storeDayStart(first), $lt: monthEnd, $lte: now };
  const closings = await CashClosing.find({ periodEnd: monthRange })
    .select("periodStart periodEnd totalCents")
    .sort({ periodEnd: 1 })
    .lean();
  let periodShifts: { date: string; start: string; end: string }[] = [];
  if (closings.length) {
    const earliest = storeNow(closings[0].periodStart).date;
    periodShifts = await Shift.find({ staffId: member._id, date: { $gte: earliest, $lte: last } }).select("date start end").lean();
  }
  const periods = closings.map((c) => {
    const startMs = c.periodStart.getTime();
    const endMs = c.periodEnd.getTime();
    const workedPeriod = periodShifts.some((s) => shiftInstant(s.date, s.start) < endMs && shiftInstant(s.date, s.end) > startMs);
    return {
      periodStart: c.periodStart,
      periodEnd: c.periodEnd,
      salesCents: c.totalCents,
      reached: c.totalCents >= settings.dailyGoalCents,
      worked: workedPeriod,
    };
  });
  const periodsEarned = periods.filter((p) => p.reached && p.worked).length;
  const goal = {
    goalCents: settings.dailyGoalCents,
    periodsEarned,
    periods,
    ...(worked ? capped(periodsEarned * settings.goalBonusPerPeriodCents, settings.goalBonusCapCents) : { amountCents: 0, capped: false }),
  };

  // ---------- Fotos y videos: por cada uno aprobado en el mes ----------
  // No depende de los turnos: se gana por el trabajo entregado. Cuenta la primera aprobacion, aunque
  // despues se haya retirado de la carta. Las aprobadas antes de approvedAt, por reviewedAt.
  const [photos, videos] = await Promise.all(
    (["FOTO", "VIDEO"] as const).map((type) =>
      CustomerPhoto.countDocuments({
        staffId: member._id,
        ...(type === "VIDEO" ? { mediaType: "VIDEO" } : { mediaType: { $ne: "VIDEO" } }),
        $or: [{ approvedAt: monthRange }, { approvedAt: { $exists: false }, status: "APROBADA", reviewedAt: monthRange }],
      })
    )
  );
  const media = {
    photos,
    videos,
    // Siempre: una foto aprobada despues de desactivar la cuenta se subio cuando aun trabajaba.
    ...capped((photos + videos) * (settings.mediaBonusPerItemCents ?? DEFAULT_MEDIA_BONUS_CENTS), settings.mediaBonusCapCents),
  };

  return {
    month,
    worked,
    employed,
    skills,
    seniority,
    goal,
    media,
    totalCents: skills.amountCents + seniority.amountCents + goal.amountCents + media.amountCents,
  };
}
