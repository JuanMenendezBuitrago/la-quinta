import { Types } from "mongoose";
import { GraphQLContext, requireOwnStaffSession } from "../../graphql/context";
import { StaffUser } from "../users/model";
import { isValidDate } from "../users/activity";
import { DEFAULT_MEDIA_BONUS_CENTS, loadPayrollSettings, PayrollSettings } from "./model";
import { staffBonuses } from "./bonuses";
import { staffPayDue, staffPayOverview } from "./due";

const MAX_AMOUNT_CENTS = 100_000_000;
const MAX_SKILLS = 30;

function amount(value: unknown, label: string) {
  if (!Number.isInteger(value) || (value as number) < 0 || (value as number) > MAX_AMOUNT_CENTS) {
    throw new Error(`${label}: escribe un importe en pesos, sin decimales`);
  }
  return value as number;
}

export const payrollResolvers = {
  Query: {
    payrollSettings: (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      return loadPayrollSettings();
    },
    staffBonuses: async (_: unknown, args: { staffId: string; month: string }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.staffId)) throw new Error("Usuario no encontrado");
      const member = await StaffUser.findById(args.staffId).lean();
      if (!member) throw new Error("Usuario no encontrado");
      const result = await staffBonuses(member, args.month, await loadPayrollSettings());
      return {
        ...result,
        goal: {
          ...result.goal,
          periods: result.goal.periods.map((p) => ({ ...p, periodStart: p.periodStart.toISOString(), periodEnd: p.periodEnd.toISOString() })),
        },
      };
    },
    staffPayDue: async (_: unknown, args: { staffId: string }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.staffId)) throw new Error("Usuario no encontrado");
      const member = await StaffUser.findById(args.staffId).lean();
      if (!member) throw new Error("Usuario no encontrado");
      return staffPayDue(member);
    },
    staffPayOverview: (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      return staffPayOverview();
    },
  },
  PayrollSettings: {
    skills: (doc: any) => doc.skills.map((s: any) => ({ id: s._id.toString(), name: s.name })),
    seniorityBonusCapCents: (doc: any) => doc.seniorityBonusCapCents ?? null,
    goalBonusCapCents: (doc: any) => doc.goalBonusCapCents ?? null,
    // Configuraciones guardadas antes de existir el bonus: el importe que fijo el dueño.
    mediaBonusPerItemCents: (doc: any) => doc.mediaBonusPerItemCents ?? DEFAULT_MEDIA_BONUS_CENTS,
    mediaBonusCapCents: (doc: any) => doc.mediaBonusCapCents ?? null,
  },
  StaffPay: {
    // Solo las que siguen en la lista: una habilidad borrada de la lista deja de contar.
    skillIds: async (pay: any) => {
      const ids: Types.ObjectId[] = pay.storedSkillIds ?? [];
      if (!ids.length) return [];
      const settings = await loadPayrollSettings();
      const current = new Set(settings.skills.map((s) => s._id.toString()));
      return ids.map((id) => id.toString()).filter((id) => current.has(id));
    },
  },
  Mutation: {
    updatePayrollSettings: async (_: unknown, args: { input: Record<string, any> }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      const input = args.input;
      const set: Record<string, unknown> = {};
      for (const [key, label] of [
        ["skillsBonusCents", "Plus de habilidades"],
        ["seniorityBonusPerMonthCents", "Plus de antigüedad por mes"],
        ["goalBonusPerPeriodCents", "Plus por objetivo cumplido"],
        ["mediaBonusPerItemCents", "Bonus por foto o vídeo"],
      ] as const) {
        if (input[key] != null) set[key] = amount(input[key], label);
      }
      for (const [key, label] of [
        ["seniorityBonusCapCents", "Tope del plus de antigüedad"],
        ["goalBonusCapCents", "Tope del plus de objetivos"],
        ["mediaBonusCapCents", "Tope del bonus por fotos y vídeos"],
      ] as const) {
        if (input[key] === null) set[key] = null;
        else if (input[key] !== undefined) set[key] = amount(input[key], label);
      }
      if (input.dailyGoalCents != null) {
        const goal = amount(input.dailyGoalCents, "Objetivo de ventas");
        if (goal < 1) throw new Error("El objetivo de ventas tiene que ser mayor que 0");
        set.dailyGoalCents = goal;
      }
      if (input.skills != null) {
        const skills = input.skills as { id?: string | null; name: string }[];
        if (skills.length > MAX_SKILLS) throw new Error(`Como mucho ${MAX_SKILLS} habilidades`);
        const seen = new Set<string>();
        set.skills = skills.map((s) => {
          const name = (s.name ?? "").trim();
          if (!name) throw new Error("Cada habilidad necesita un nombre");
          if (name.length > 80) throw new Error("El nombre de una habilidad es demasiado largo");
          const key = name.toLocaleLowerCase("es");
          if (seen.has(key)) throw new Error(`La habilidad «${name}» está repetida`);
          seen.add(key);
          // Con su id de antes, quien ya la tenia marcada la conserva.
          const id = s.id && Types.ObjectId.isValid(s.id) ? new Types.ObjectId(s.id) : new Types.ObjectId();
          return { _id: id, name };
        });
      }
      return PayrollSettings.findOneAndUpdate({}, { $set: set }, { upsert: true, new: true, setDefaultsOnInsert: true });
    },
    setStaffBonusData: async (_: unknown, args: { id: string; skillIds?: string[] | null; hireDate?: string | null }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Usuario no encontrado");
      const set: Record<string, unknown> = {};
      const unset: Record<string, 1> = {};
      if (args.skillIds != null) {
        const settings = await loadPayrollSettings();
        const current = new Set(settings.skills.map((s) => s._id.toString()));
        set.skillIds = [...new Set(args.skillIds)].filter((id) => current.has(id)).map((id) => new Types.ObjectId(id));
      }
      if (args.hireDate === null) unset.hireDate = 1;
      else if (args.hireDate !== undefined) {
        if (!isValidDate(args.hireDate)) throw new Error("La fecha de ingreso no es válida");
        set.hireDate = args.hireDate;
      }
      const updated = await StaffUser.findByIdAndUpdate(args.id, { $set: set, $unset: unset }, { new: true });
      if (!updated) throw new Error("Usuario no encontrado");
      return updated;
    },
  },
};
