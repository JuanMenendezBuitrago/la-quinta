import { Schema, model, Types } from "mongoose";

/** Habilidad de la lista del plus de habilidades. */
export interface PaySkillDoc {
  _id: Types.ObjectId;
  name: string;
}

/**
 * Configuracion de los pluses del sueldo (solo gestion la ve y la cambia: no va en SiteSettings,
 * que es publica). Documento unico, como SiteSettings. Importes en pesos, como los campos "Cents".
 *
 * El sueldo de un mes es lo de las horas (tarifa por hora de cada cuenta, ver users/activity.ts)
 * mas tres pluses de cantidad fija, cada uno con su tope:
 * - Habilidades: skillsBonusCents si tiene marcadas TODAS las habilidades de la lista (si no, nada).
 *   Es un importe unico, asi que es su propio tope.
 * - Antiguedad: seniorityBonusPerMonthCents por cada mes cumplido desde la fecha de ingreso, hasta
 *   seniorityBonusCapCents.
 * - Objetivos: goalBonusPerPeriodCents por cada periodo de caja (de un cierre al siguiente) cuyas
 *   ventas cobradas lleguen a dailyGoalCents y en el que tuvo turno, hasta goalBonusCapCents.
 * - Fotos y videos: mediaBonusPerItemCents por cada foto o video de un producto que subio y gestion
 *   aprobo ese mes (aunque despues se retire de la carta), hasta mediaBonusCapCents.
 * Un tope null = sin tope.
 */
export interface PayrollSettingsDoc {
  skills: PaySkillDoc[];
  skillsBonusCents: number;
  seniorityBonusPerMonthCents: number;
  seniorityBonusCapCents?: number | null;
  dailyGoalCents: number;
  goalBonusPerPeriodCents: number;
  goalBonusCapCents?: number | null;
  mediaBonusPerItemCents: number;
  mediaBonusCapCents?: number | null;
}

export const DEFAULT_DAILY_GOAL_CENTS = 1_200_000;
export const DEFAULT_MEDIA_BONUS_CENTS = 5_000;

/** Lista inicial de habilidades (la que dio el dueño el 2026-12-10); se edita en Configuracion. */
export const DEFAULT_SKILLS = [
  "Manejo de la máquina de espresso",
  "Métodos de elaboración",
  "Uso de la plataforma",
  "Horneado",
  "Coctelería",
  "Bebidas frías",
  "Platos especiales",
  "Apertura y cierre del local",
];

const payrollSettingsSchema = new Schema<PayrollSettingsDoc>({
  skills: {
    type: [new Schema<PaySkillDoc>({ name: { type: String, required: true, trim: true, maxlength: 80 } })],
    default: () => DEFAULT_SKILLS.map((name) => ({ _id: new Types.ObjectId(), name })) as any,
  },
  skillsBonusCents: { type: Number, default: 0, min: 0 },
  seniorityBonusPerMonthCents: { type: Number, default: 0, min: 0 },
  seniorityBonusCapCents: { type: Number, default: null, min: 0 },
  dailyGoalCents: { type: Number, default: DEFAULT_DAILY_GOAL_CENTS, min: 1 },
  goalBonusPerPeriodCents: { type: Number, default: 0, min: 0 },
  goalBonusCapCents: { type: Number, default: null, min: 0 },
  mediaBonusPerItemCents: { type: Number, default: DEFAULT_MEDIA_BONUS_CENTS, min: 0 },
  mediaBonusCapCents: { type: Number, default: null, min: 0 },
});

export const PayrollSettings = model<PayrollSettingsDoc>("PayrollSettings", payrollSettingsSchema);

export function loadPayrollSettings() {
  return PayrollSettings.findOneAndUpdate({}, {}, { upsert: true, new: true, setDefaultsOnInsert: true }).exec();
}
