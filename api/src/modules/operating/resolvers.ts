import { Types } from "mongoose";
import { GraphQLContext, requireOwnStaffSession } from "../../graphql/context";
import { OperatingCategory, OperatingCost, OperatingFrequency } from "./model";
import { operatingSummary } from "./summary";

const MAX_AMOUNT_CENTS = 100_000_000;

interface OperatingCostInput {
  name: string;
  category: OperatingCategory;
  amountCents: number;
  frequency: OperatingFrequency;
}

function clean(input: OperatingCostInput) {
  const name = input.name.trim();
  if (!name) throw new Error("Escribe el nombre del gasto");
  if (name.length > 80) throw new Error("El nombre es demasiado largo");
  if (input.amountCents < 1 || input.amountCents > MAX_AMOUNT_CENTS) throw new Error("Importe no válido");
  return { name, category: input.category, amountCents: input.amountCents, frequency: input.frequency };
}

export const operatingResolvers = {
  Query: {
    operatingSummary: (_: unknown, args: { month: string }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      return operatingSummary(args.month);
    },
  },
  Mutation: {
    saveOperatingCost: async (_: unknown, args: { id?: string | null; input: OperatingCostInput }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      const data = clean(args.input);
      if (!args.id) {
        await OperatingCost.create(data);
        return true;
      }
      const updated = Types.ObjectId.isValid(args.id) && (await OperatingCost.findByIdAndUpdate(args.id, { $set: data }));
      if (!updated) throw new Error("Gasto no encontrado");
      return true;
    },
    deleteOperatingCost: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      const deleted = Types.ObjectId.isValid(args.id) && (await OperatingCost.findByIdAndDelete(args.id));
      if (!deleted) throw new Error("Gasto no encontrado");
      return true;
    },
  },
};
