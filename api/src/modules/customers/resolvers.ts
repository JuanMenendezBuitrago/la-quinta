import { Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { User, StaffUser, UserDoc } from "../users/model";
import { addDays, storeDayStart, storeNow } from "../users/activity";
import { env } from "../../config/env";
import { Order } from "../orders/model";
import { LoyaltyTransaction } from "../loyalty/model";
import { rewardThresholdStamps } from "../settings/resolvers";
import { fuzzyFilter } from "../../lib/fuzzy";
import { validBirthday } from "../users/birthday";
import { looksLikeTestEmail, purgePreview, purgeTestCustomer } from "./purge";

const MAX_PAGE_SIZE = 100;

function escapeRegex(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Pedidos y sellos agregados de varios clientes a la vez (una consulta por coleccion). */
async function statsFor(customerIds: Types.ObjectId[]) {
  const [orderStats, stampStats] = await Promise.all([
    Order.aggregate<{
      _id: Types.ObjectId;
      ordersCount: number;
      deliveredCount: number;
      cancelledCount: number;
      spentCents: number;
      lastOrderAt: Date;
    }>([
      { $match: { customerId: { $in: customerIds } } },
      {
        $group: {
          _id: "$customerId",
          ordersCount: { $sum: 1 },
          // Cerrados: entregados y, si son de mesa, cobrados (lo servido sin cobrar no cuenta como gastado).
          deliveredCount: { $sum: { $cond: [{ $gt: ["$completedAt", null] }, 1, 0] } },
          cancelledCount: { $sum: { $cond: [{ $eq: ["$status", "CANCELADO"] }, 1, 0] } },
          spentCents: { $sum: { $cond: [{ $gt: ["$completedAt", null] }, "$totalCents", 0] } },
          lastOrderAt: { $max: "$createdAt" },
        },
      },
    ]),
    LoyaltyTransaction.aggregate<{ _id: Types.ObjectId; balance: number }>([
      { $match: { customerId: { $in: customerIds } } },
      { $group: { _id: "$customerId", balance: { $sum: "$stamps" } } },
    ]),
  ]);
  return {
    orders: new Map(orderStats.map((s) => [s._id.toString(), s])),
    stamps: new Map(stampStats.map((s) => [s._id.toString(), s.balance])),
  };
}

function summary(user: UserDoc, stats: Awaited<ReturnType<typeof statsFor>>, threshold: number) {
  const id = user._id.toString();
  const o = stats.orders.get(id);
  const balance = stats.stamps.get(id) ?? 0;
  return {
    id,
    name: user.name,
    email: user.email ?? null,
    phone: user.phone ?? null,
    customerCode: user.customerCode,
    avatar: user.avatar ?? null,
    birthday: user.birthday ? { month: user.birthday.month, day: user.birthday.day } : null,
    createdAt: user.createdAt.toISOString(),
    ordersCount: o?.ordersCount ?? 0,
    deliveredCount: o?.deliveredCount ?? 0,
    cancelledCount: o?.cancelledCount ?? 0,
    spentCents: o?.spentCents ?? 0,
    lastOrderAt: o?.lastOrderAt?.toISOString() ?? null,
    stampsBalance: balance,
    rewardAvailable: balance >= threshold,
    isTest: !!user.isTest,
    looksLikeTest: looksLikeTestEmail(user.email),
  };
}

/**
 * Altas de clientes por dia (en hora de la tienda) y cuantos habia al acabar cada uno. Sin las cuentas
 * eliminadas ni las de prueba, tampoco en los dias en que existian.
 */
async function customerSignups(days: number, now = new Date()) {
  const today = storeNow(now).date;
  const first = addDays(today, 1 - days);
  const filter = { deletedAt: { $exists: false }, isTest: { $ne: true } };
  const [before, groups] = await Promise.all([
    User.countDocuments({ ...filter, createdAt: { $lt: storeDayStart(first) } }),
    User.aggregate<{ _id: string; n: number }>([
      { $match: { ...filter, createdAt: { $gte: storeDayStart(first) } } },
      { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: env.storeTimeZone } }, n: { $sum: 1 } } },
    ]),
  ]);
  const byDay = new Map(groups.map((g) => [g._id, g.n]));
  let total = before;
  return Array.from({ length: days }, (_, i) => {
    const date = addDays(first, i);
    const count = byDay.get(date) ?? 0;
    total += count;
    return { date, count, total };
  });
}

/**
 * Vista de clientes para el personal (barra y gestion): como "privacy", reune datos de varios modulos
 * (usuarios, pedidos, fidelizacion); las acciones sobre sellos viven en "loyalty". De los datos del
 * cliente, el personal solo cambia el cumpleaños (el cliente lo indica una vez y no puede cambiarlo).
 */
export const customersResolvers = {
  Query: {
    customerSignups: (_: unknown, args: { days?: number | null }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return customerSignups(Math.min(Math.max(args.days ?? 30, 1), 366));
    },
    customers: async (
      _: unknown,
      args: { search?: string; limit?: number; offset?: number; testOnly?: boolean | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["barra", "gestion"]);
      const filter: Record<string, unknown> = { deletedAt: { $exists: false } };
      // De prueba: las marcadas y las que lo parecen por el correo (para revisarlas y marcarlas)
      if (args.testOnly) {
        const candidates = await User.find(filter).select("email isTest").lean();
        filter._id = { $in: candidates.filter((u) => u.isTest || looksLikeTestEmail(u.email)).map((u) => u._id) };
      }
      const search = args.search?.trim().slice(0, 80);
      const limit = Math.min(Math.max(args.limit ?? 25, 1), MAX_PAGE_SIZE);
      const offset = Math.max(args.offset ?? 0, 0);

      let total: number;
      let users: UserDoc[];
      if (search) {
        // Email, telefono o codigo: contienen lo escrito, tal cual. Nombre: sin tildes, palabras en
        // cualquier orden y con alguna errata (lib/fuzzy). Primero lo de email/telefono/codigo, luego
        // los nombres de mejor a peor. Se puntua en memoria con lo minimo de cada cliente.
        const re = new RegExp(escapeRegex(search), "i");
        const all = await User.find(filter).select("name email phone customerCode").lean();
        const byField = all.filter((u) => [u.email, u.phone, u.customerCode].some((v) => v && re.test(v)));
        const fieldIds = new Set(byField.map((u) => u._id.toString()));
        const byName = fuzzyFilter(
          all.filter((u) => !fieldIds.has(u._id.toString())),
          search,
          (u) => u.name ?? "",
          Infinity
        );
        const ids = [...byField, ...byName].map((u) => u._id);
        total = ids.length;
        const pageIds = ids.slice(offset, offset + limit);
        const docs = await User.find({ _id: { $in: pageIds } }).lean<UserDoc[]>();
        const byId = new Map(docs.map((d) => [d._id.toString(), d]));
        users = pageIds.map((id) => byId.get(id.toString())).filter((d): d is UserDoc => !!d);
      } else {
        [total, users] = await Promise.all([
          User.countDocuments(filter),
          User.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).lean<UserDoc[]>(),
        ]);
      }
      const stats = await statsFor(users.map((u) => u._id));
      const threshold = await rewardThresholdStamps();
      return { total, items: users.map((u) => summary(u, stats, threshold)) };
    },

    customerPurgePreview: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      return purgePreview(args.id);
    },

    customerDetail: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Cliente no encontrado");
      const user = await User.findOne({ _id: args.id, deletedAt: { $exists: false } }).lean<UserDoc>();
      if (!user) throw new Error("Cliente no encontrado");

      const [stats, orders, movements, threshold] = await Promise.all([
        statsFor([user._id]),
        Order.find({ customerId: user._id }).sort({ createdAt: -1 }).exec(),
        LoyaltyTransaction.find({ customerId: user._id }).sort({ createdAt: -1 }).lean(),
        rewardThresholdStamps(),
      ]);
      const orderCodes = new Map(orders.map((o) => [o._id.toString(), o.code]));
      const staffIds = [...new Set(movements.flatMap((m) => (m.staffId ? [m.staffId.toString()] : [])))];
      const staffNames = new Map(
        (await StaffUser.find({ _id: { $in: staffIds } }).select("name").lean()).map((s) => [s._id.toString(), s.name])
      );

      return {
        customer: summary(user, stats, threshold),
        rewardThreshold: threshold,
        orders,
        stamps: movements.map((m) => ({
          id: m._id.toString(),
          stamps: m.stamps,
          reason: m.reason,
          note: m.note ?? null,
          orderCode: m.orderId ? orderCodes.get(m.orderId.toString()) ?? null : null,
          staffName: m.staffId ? staffNames.get(m.staffId.toString()) ?? null : null,
          items: (m.items ?? []).map((i) => ({ name: i.name, stamps: i.stamps })),
          createdAt: m.createdAt.toISOString(),
        })),
      };
    },
  },

  Mutation: {
    setCustomerTest: async (_: unknown, args: { customerId: string; isTest: boolean }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.customerId)) throw new Error("Cliente no encontrado");
      const updated = await User.updateOne(
        { _id: args.customerId, deletedAt: { $exists: false } },
        args.isTest ? { $set: { isTest: true } } : { $unset: { isTest: 1 } }
      );
      if (!updated.matchedCount) throw new Error("Cliente no encontrado");
      return args.isTest;
    },
    purgeTestCustomer: async (_: unknown, args: { customerId: string; confirmCode: string }, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx, ["gestion"]);
      return purgeTestCustomer(args.customerId, args.confirmCode, staff.id);
    },
    setCustomerBirthday: async (
      _: unknown,
      args: { customerId: string; month?: number | null; day?: number | null },
      ctx: GraphQLContext
    ) => {
      requireStaff(ctx, ["barra", "gestion"]);
      if (!Types.ObjectId.isValid(args.customerId)) throw new Error("Cliente no encontrado");
      const clear = args.month == null && args.day == null;
      if (!clear && (args.month == null || args.day == null)) throw new Error("Indica el dia y el mes");
      const birthday = clear ? null : validBirthday(args.month!, args.day!);
      const updated = await User.findOneAndUpdate(
        { _id: args.customerId, deletedAt: { $exists: false } },
        birthday ? { $set: { birthday } } : { $unset: { birthday: 1 } },
        { new: true }
      ).lean<UserDoc>();
      if (!updated) throw new Error("Cliente no encontrado");
      return birthday;
    },
  },
};
