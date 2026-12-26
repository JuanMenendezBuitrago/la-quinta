import { GraphQLContext, requireCustomer, requireStaff } from "../../graphql/context";
import { User } from "../users/model";
import { LoyaltyTransaction } from "./model";
import { assertRewardAvailable, stampsBalance, withCardLock } from "./redemption";
import { checkRedeemCode, issueRedeemCode } from "./redeemCode";
import { cardStampsView } from "./card";
import { rewardThresholdStamps } from "../settings/resolvers";

async function loadStatus(customerId: string) {
  const history = await LoyaltyTransaction.find({ customerId }).sort({ createdAt: -1 });
  const balance = history.reduce((sum, tx) => sum + tx.stamps, 0);
  const threshold = await rewardThresholdStamps();
  return {
    balance,
    rewardThreshold: threshold,
    rewardAvailable: balance >= threshold,
    history,
    cardStamps: () => cardStampsView(customerId),
  };
}

export const loyaltyResolvers = {
  Query: {
    myLoyaltyStatus: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      return loadStatus(customerId);
    },
  },
  // Customer llega como documento de User (_id); CustomerMatch, ya con id en texto.
  Customer: {
    rewardAvailable: async (c: any) => (await stampsBalance(String(c._id))) >= (await rewardThresholdStamps()),
    stampsBalance: (c: any) => stampsBalance(String(c._id)),
  },
  CustomerDetail: {
    cardStamps: (d: { customer: { id: string } }) => cardStampsView(d.customer.id),
  },
  CustomerMatch: {
    rewardAvailable: async (c: any) => (await stampsBalance(c.id)) >= (await rewardThresholdStamps()),
  },
  LoyaltyTransaction: {
    id: (doc: any) => doc._id.toString(),
    createdAt: (doc: any) => doc.createdAt.toISOString(),
  },
  Mutation: {
    requestRedeemCode: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      await assertRewardAvailable(customerId);
      return issueRedeemCode(customerId);
    },
    checkRedeemCode: async (_: unknown, args: { customerId: string; code: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      await checkRedeemCode(args.customerId, args.code);
      return true;
    },
    adjustCustomerStamps: async (
      _: unknown,
      args: { customerId: string; stamps: number; note: string },
      ctx: GraphQLContext
    ) => {
      const staff = requireStaff(ctx, ["barra", "gestion"]);
      const note = args.note.trim();
      if (!Number.isInteger(args.stamps) || args.stamps === 0) throw new Error("Indica cuantos sellos sumar o restar");
      if (Math.abs(args.stamps) > 100) throw new Error("Un ajuste no puede pasar de 100 sellos");
      if (!note) throw new Error("Indica el motivo del ajuste");
      await requireActiveCustomer(args.customerId);

      await withCardLock(args.customerId, async () => {
        const status = await loadStatus(args.customerId);
        if (status.balance + args.stamps < 0) {
          throw new Error(`El cliente tiene ${status.balance} sellos: no se le pueden restar ${-args.stamps}`);
        }
        // Con la tarjeta llena no se suman mas hasta que se canjea.
        if (args.stamps > 0 && status.balance + args.stamps > status.rewardThreshold) {
          const room = Math.max(0, status.rewardThreshold - status.balance);
          throw new Error(
            room === 0
              ? "La tarjeta está llena: no se suman más sellos hasta que se canjee"
              : `En la tarjeta solo caben ${room} ${room === 1 ? "sello más" : "sellos más"} hasta que se canjee`
          );
        }
        await LoyaltyTransaction.create({
          customerId: args.customerId,
          stamps: args.stamps,
          reason: "ajuste",
          staffId: staff.id,
          note,
        });
      });
      return loadStatus(args.customerId);
    },
  },
};

async function requireActiveCustomer(customerId: string) {
  const exists = await User.exists({ _id: customerId, deletedAt: { $exists: false } });
  if (!exists) throw new Error("Cliente no encontrado");
}
