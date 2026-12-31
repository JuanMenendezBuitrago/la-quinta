import { Schema, model, Types } from "mongoose";

export type OperatingCategory = "ALQUILER" | "SERVICIOS" | "PERSONAL" | "IMPUESTOS" | "MANTENIMIENTO" | "OTROS";
export const OPERATING_CATEGORIES: OperatingCategory[] = ["ALQUILER", "SERVICIOS", "PERSONAL", "IMPUESTOS", "MANTENIMIENTO", "OTROS"];

/** Cada cuanto se paga y cuantas veces al año. */
export const TIMES_PER_YEAR = { SEMANA: 52, QUINCENA: 24, MES: 12, BIMESTRE: 6, TRIMESTRE: 4, SEMESTRE: 2, ANUAL: 1 } as const;
export type OperatingFrequency = keyof typeof TIMES_PER_YEAR;

/**
 * Gasto fijo del local (alquiler, internet, contador...): lo que cuesta tenerlo abierto, se venda o
 * no. Es una prevision, aparte de los gastos que se apuntan en la caja (modules/expenses). Los
 * sueldos no van aqui: salen de los turnos y los pluses (ver summary.ts).
 */
export interface OperatingCostDoc {
  _id: Types.ObjectId;
  name: string;
  category: OperatingCategory;
  amountCents: number; // lo que se paga cada vez
  frequency: OperatingFrequency;
}

const operatingCostSchema = new Schema<OperatingCostDoc>({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  category: { type: String, enum: OPERATING_CATEGORIES, required: true },
  amountCents: { type: Number, required: true, min: 1 },
  frequency: { type: String, enum: Object.keys(TIMES_PER_YEAR), required: true },
});

export const OperatingCost = model<OperatingCostDoc>("OperatingCost", operatingCostSchema);

/** Lo que supone al mes: un recibo bimestral cuenta la mitad; uno anual, la doceava parte. */
export function monthlyCents(cost: Pick<OperatingCostDoc, "amountCents" | "frequency">) {
  return Math.round((cost.amountCents * TIMES_PER_YEAR[cost.frequency]) / 12);
}
