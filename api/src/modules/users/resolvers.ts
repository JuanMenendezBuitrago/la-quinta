import { Types } from "mongoose";
import { GraphQLError } from "graphql";
import bcrypt from "bcryptjs";
import { emailKey } from "./emailKey";
import { GraphQLContext, isActingCandidate, requireCustomer, requireOwnStaffSession, requireStaff } from "../../graphql/context";
import { User, StaffUser, StaffRole, DEFAULT_WEEKLY_HOURS } from "./model";
import { requestOtp, verifyOtpAndIssueToken, loginStaff, loginStaffById, hashPassword, signStaffToken, requestStaffPasswordReset, resetStaffPassword, sessionsCutoff, loginRequirementsFor } from "./auth";
import { presetAvatarValue, removeAvatarFile } from "./avatar";
import { validBirthday } from "./birthday";
import { UPLOAD_DIR } from "../uploads/router";
import { MenuItem } from "../menu/model";
import { Order } from "../orders/model";
import { CashClosing } from "../cash/model";
import { Expense } from "../expenses/model";
import { LoyaltyTransaction } from "../loyalty/model";
import { StockMovement } from "../inventory/model";
import { NewsletterCampaign } from "../newsletter/model";
import { Shift } from "../shifts/model";
import { Task } from "../tasks/model";
import { isValidDate, staffActivity, storeNow } from "./activity";
import { fuzzyFilter } from "../../lib/fuzzy";

/**
 * Lo que queda a nombre de una cuenta del personal (pedidos que tomo, movio o cobro, cierres,
 * gastos...). Con algo de eso no se borra: el historial perderia quien lo hizo; se desactiva.
 */
async function staffRecords(staffId: string) {
  const id = new Types.ObjectId(staffId);
  const checks: [string, Promise<unknown>][] = [
    ["pedidos", Order.exists({ $or: [{ createdByStaffId: id }, { paidByStaffId: id }, { "payments.staffId": id }, { "statusHistory.staffId": id }] })],
    ["cierres de caja", CashClosing.exists({ staffId: id })],
    ["gastos", Expense.exists({ staffId: id })],
    ["movimientos de sellos", LoyaltyTransaction.exists({ staffId: id })],
    ["movimientos de inventario", StockMovement.exists({ staffId: id })],
    ["envíos de novedades", NewsletterCampaign.exists({ createdByStaffId: id })],
  ];
  const found = await Promise.all(checks.map(([, check]) => check));
  return checks.filter((_, i) => found[i]).map(([label]) => label);
}

const MAX_NAME_MATCHES = 8;

/** Filtro de codigo, telefono o email EXACTOS (lo que el cliente le dice al personal). */
function exactCustomerFilter(query: string) {
  const byCode = /^(lq-?)?\d{4}$/i.test(query) ? `LQ-${query.replace(/\D/g, "")}` : null;
  if (byCode) return [{ customerCode: byCode }];
  if (query.includes("@")) return [{ email: query.toLowerCase() }, { emailKey: emailKey(query) }];
  return [{ phone: query }, { phone: query.replace(/[\s-]/g, "") }];
}

function toMatch(user: { _id: Types.ObjectId; name: string; customerCode: string; avatar?: string | null }) {
  return { id: user._id.toString(), name: user.name, customerCode: user.customerCode, avatar: user.avatar ?? null };
}

export const usersResolvers = {
  Query: {
    me: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      if (!ctx.customerId) return null;
      return User.findById(ctx.customerId).exec();
    },
    // La cuenta con la que se entro; en una compartida, quien la usa va en actingAs.
    myStaffProfile: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      if (!ctx.staff) return null;
      return StaffUser.findById(ctx.staff.accountId).exec();
    },
    myFavoriteMenuItemIds: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      if (!ctx.customerId) return [];
      const user = await User.findById(ctx.customerId).select("favoriteMenuItemIds").lean();
      return (user?.favoriteMenuItemIds ?? []).map((id) => id.toString());
    },
    lookupCustomer: async (_: unknown, args: { query: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      const query = args.query.trim();
      if (!query) return null;
      const user = await User.findOne({ $or: exactCustomerFilter(query), deletedAt: { $exists: false } })
        .select("name customerCode avatar")
        .lean();
      return user ? toMatch(user) : null;
    },
    searchCustomers: async (_: unknown, args: { query: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["barra", "gestion"]);
      const query = args.query.trim().slice(0, 80);
      if (!query) return [];
      const exact = await User.findOne({ $or: exactCustomerFilter(query), deletedAt: { $exists: false } })
        .select("name customerCode avatar")
        .lean();
      if (exact) return [toMatch(exact)];
      // Por nombre solo con 3 letras o mas: con menos saldria media lista de clientes.
      if (query.replace(/[^\p{L}]/gu, "").length < 3) return [];
      // Sin tildes, palabras en cualquier orden y con alguna errata ("jose garsia" -> "José García"):
      // se puntua en memoria (solo nombre, codigo y avatar de cada cliente; son pocos miles como mucho).
      const users = await User.find({ deletedAt: { $exists: false } }).select("name customerCode avatar").lean();
      return fuzzyFilter(users, query, (u) => u.name, MAX_NAME_MATCHES).map(toMatch);
    },
    staffLoginOptions: async () => {
      const staff = await StaffUser.find({ active: { $ne: false } }).select("name avatar shared").sort({ name: 1 }).lean();
      return staff.map((s) => ({ id: s._id.toString(), name: s.name, avatar: s.avatar ?? null, shared: !!s.shared }));
    },
    actingStaffOptions: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx);
      const staff = await StaffUser.find({ active: { $ne: false }, shared: { $ne: true } }).select("name avatar").sort({ name: 1 }).lean();
      return staff.map((s) => ({ id: s._id.toString(), name: s.name, avatar: s.avatar ?? null, shared: false }));
    },
    staffUsers: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      return StaffUser.find().sort({ name: 1 }).exec();
    },
    staffActivity: async (_: unknown, args: { staffId: string; from: string; to: string }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.staffId)) throw new Error("Usuario no encontrado");
      const member = await StaffUser.findById(args.staffId).lean();
      if (!member) throw new Error("Usuario no encontrado");
      return staffActivity(member, args.from, args.to);
    },
    loginRequirements: (_: unknown, args: { identifier: string }) => loginRequirementsFor(args.identifier),
  },
  Staff: {
    deletable: async (doc: any) => (await staffRecords(doc._id.toString())).length === 0,
    shared: (doc: any) => !!doc.shared,
    socialMedia: (doc: any) => !!doc.socialMedia,
    // El sueldo solo lo ve gestion entrando con su propia cuenta (no barra, ni una compartida).
    pay: (doc: any, _: unknown, ctx: GraphQLContext) => {
      const staff = ctx.staff;
      if (!staff || staff.role !== "gestion" || staff.id !== staff.accountId) return null;
      return {
        hourlyRateCents: doc.hourlyRateCents ?? null,
        overtimeRateCents: doc.overtimeRateCents ?? null,
        weeklyHours: doc.weeklyHours ?? DEFAULT_WEEKLY_HOURS,
        lastPaidDate: doc.lastPaidDate ?? null,
        // Pluses: los resuelve modules/payroll (StaffPay.hireDate / skillIds).
        hireDate: doc.hireDate ?? null,
        storedSkillIds: doc.skillIds ?? [],
      };
    },
    // Solo en la propia sesion (myStaffProfile): quien esta usando la cuenta compartida.
    actingAs: (doc: any, _: unknown, ctx: GraphQLContext) => {
      const staff = ctx.staff;
      if (!staff || staff.id === staff.accountId || doc._id.toString() !== staff.accountId) return null;
      return StaffUser.findById(staff.id).exec();
    },
    // Solo en la propia sesion: el rol con el que gestion esta viendo el panel (null si el suyo).
    viewAs: (doc: any, _: unknown, ctx: GraphQLContext) =>
      ctx.staff?.viewAs && doc._id.toString() === ctx.staff.accountId ? ctx.staff.viewAs : null,
  },
  Mutation: {
    requestOtp: async (_: unknown, args: { identifier: string }, ctx: GraphQLContext) => {
      await requestOtp(args.identifier, ctx.clientIp);
      return true;
    },
    customerLogout: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      // Sin sesion valida no hay nada que cerrar: la web borra la cookie igualmente.
      if (!ctx.customerId) return true;
      await User.updateOne({ _id: ctx.customerId }, { sessionsValidFrom: sessionsCutoff() });
      return true;
    },
    verifyOtp: async (
      _: unknown,
      args: {
        identifier: string;
        code: string;
        name?: string;
        acceptPrivacyPolicy?: boolean;
        subscribeNewsletter?: boolean;
        birthday?: { month: number; day: number } | null;
      },
      ctx: GraphQLContext
    ) => {
      const { token, user } = await verifyOtpAndIssueToken(
        args.identifier,
        args.code,
        args.name,
        args.acceptPrivacyPolicy === true,
        args.subscribeNewsletter === true,
        ctx.clientIp,
        args.birthday ?? null
      );
      return { token, customer: user };
    },
    updateMyProfile: async (_: unknown, args: { name: string }, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      const name = args.name.trim();
      if (!name) throw new Error("El nombre no puede estar vacio");
      if (name.length > 80) throw new Error("El nombre es demasiado largo");
      return User.findByIdAndUpdate(customerId, { name }, { new: true }).exec();
    },
    setMyBirthday: async (_: unknown, args: { month: number; day: number }, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      const birthday = validBirthday(args.month, args.day);
      // Solo si aun no lo tiene (en la misma consulta: dos envios a la vez no lo sobrescriben).
      const updated = await User.findOneAndUpdate(
        { _id: customerId, deletedAt: { $exists: false }, birthday: { $exists: false } },
        { $set: { birthday } },
        { new: true }
      ).exec();
      if (updated) return updated;
      const exists = await User.exists({ _id: customerId, deletedAt: { $exists: false } });
      throw new Error(exists ? "Tu cumpleaños ya está guardado: para cambiarlo, pídelo en el local" : "Cuenta no encontrada");
    },
    setMyAvatar: async (_: unknown, args: { preset?: string | null }, ctx: GraphQLContext) => {
      const customerId = requireCustomer(ctx);
      const avatar = presetAvatarValue(args.preset);
      const update = avatar ? { $set: { avatar } } : { $unset: { avatar: 1 } };
      const previous = await User.findByIdAndUpdate(customerId, update).lean();
      if (!previous) throw new Error("Cuenta no encontrada");
      await removeAvatarFile(previous.avatar, UPLOAD_DIR);
      return User.findById(customerId).exec();
    },
    setFavoriteMenuItems: async (
      _: unknown,
      args: { menuItemIds: string[]; favorite: boolean },
      ctx: GraphQLContext
    ) => {
      const customerId = requireCustomer(ctx);
      if (args.menuItemIds.length > 20) throw new Error("Demasiados productos a la vez");
      let ids = args.menuItemIds.filter((id) => Types.ObjectId.isValid(id));
      // Al marcar, solo productos que existen; al desmarcar da igual (puede que ya se borraran).
      if (args.favorite) ids = (await MenuItem.find({ _id: { $in: ids } }).select("_id").lean()).map((m) => m._id.toString());
      const update = args.favorite
        ? { $addToSet: { favoriteMenuItemIds: { $each: ids } } }
        : { $pull: { favoriteMenuItemIds: { $in: ids } } };
      const user = await User.findByIdAndUpdate(customerId, update, { new: true }).select("favoriteMenuItemIds").lean();
      return (user?.favoriteMenuItemIds ?? []).map((id) => id.toString());
    },
    setStaffAvatar: async (_: unknown, args: { id: string; preset?: string | null }, ctx: GraphQLContext) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Usuario no encontrado");
      const avatar = presetAvatarValue(args.preset);
      const update = avatar ? { $set: { avatar } } : { $unset: { avatar: 1 } };
      const previous = await StaffUser.findByIdAndUpdate(args.id, update).lean();
      if (!previous) throw new Error("Usuario no encontrado");
      await removeAvatarFile(previous.avatar, UPLOAD_DIR);
      return StaffUser.findById(args.id).exec();
    },
    setMyStaffAvatar: async (_: unknown, args: { preset?: string | null }, ctx: GraphQLContext) => {
      const staff = requireOwnStaffSession(ctx, ["barra", "gestion"]);
      const avatar = presetAvatarValue(args.preset);
      const update = avatar ? { $set: { avatar } } : { $unset: { avatar: 1 } };
      const previous = await StaffUser.findByIdAndUpdate(staff.id, update).lean();
      if (!previous) throw new Error("Usuario no encontrado");
      await removeAvatarFile(previous.avatar, UPLOAD_DIR);
      return StaffUser.findById(staff.id).exec();
    },
    staffLogin: async (_: unknown, args: { email: string; password: string }, ctx: GraphQLContext) => {
      const { token, staff } = await loginStaff(args.email, args.password, ctx.clientIp);
      return { token, staff };
    },
    staffLoginById: async (_: unknown, args: { id: string; password: string }, ctx: GraphQLContext) => {
      const { token, staff } = await loginStaffById(args.id, args.password, ctx.clientIp);
      return { token, staff };
    },
    requestStaffPasswordReset: (_: unknown, args: { id?: string | null; email?: string | null }) =>
      requestStaffPasswordReset(args),
    resetStaffPassword: async (
      _: unknown,
      args: { id?: string | null; email?: string | null; code: string; newPassword: string },
      ctx: GraphQLContext
    ) => resetStaffPassword(args, args.code, args.newPassword, ctx.clientIp),
    setActingStaff: async (_: unknown, args: { staffId: string }, ctx: GraphQLContext) => {
      const session = requireStaff(ctx);
      const account = await StaffUser.findById(session.accountId);
      if (!account?.shared) throw new Error("Solo en una cuenta compartida se elige quien la usa");
      if (!(await isActingCandidate(args.staffId))) throw new Error("Esa persona no puede usar la cuenta compartida");
      return { token: signStaffToken(account, args.staffId, session.viewAs), staff: account };
    },
    // Gestion: ver el panel con otro rol (o volver al suyo con null) para comprobar los permisos.
    // Se mira el rol de la cuenta, no el de la sesion: asi se puede volver estando "como barra".
    setStaffViewAs: async (_: unknown, args: { role?: StaffRole | null }, ctx: GraphQLContext) => {
      const session = requireStaff(ctx);
      const account = await StaffUser.findById(session.accountId);
      if (account?.role !== "gestion") {
        throw new GraphQLError("Solo gestion puede ver el panel con otro rol", { extensions: { code: "FORBIDDEN" } });
      }
      const viewAs = args.role && args.role !== account.role ? args.role : undefined;
      const actor = session.id !== session.accountId ? session.id : undefined;
      return { token: signStaffToken(account, actor, viewAs), staff: account };
    },
    createStaffUser: async (
      _: unknown,
      args: { name: string; email: string; password: string; role: "barra" | "gestion"; shared?: boolean | null; socialMedia?: boolean | null },
      ctx: GraphQLContext
    ) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      const email = args.email.toLowerCase().trim();
      const existing = await StaffUser.findOne({ email });
      if (existing) throw new Error("Ya existe un usuario con ese email");
      return StaffUser.create({
        name: args.name.trim(),
        email,
        passwordHash: await hashPassword(args.password),
        role: args.role,
        shared: !!args.shared,
        socialMedia: !!args.socialMedia,
      });
    },
    updateStaffUser: async (
      _: unknown,
      args: { id: string; name?: string; role?: "barra" | "gestion"; password?: string; active?: boolean; shared?: boolean | null; socialMedia?: boolean | null },
      ctx: GraphQLContext
    ) => {
      const staff = requireOwnStaffSession(ctx, ["gestion"]);
      const own = args.id === staff.id;
      if (own && args.role && args.role !== "gestion") {
        throw new Error("No puedes quitarte a ti mismo el rol de gestion");
      }
      if (own && args.active === false) {
        throw new Error("No puedes desactivar tu propia cuenta");
      }
      const update: Record<string, unknown> = {};
      if (args.name !== undefined) update.name = args.name.trim();
      if (args.role !== undefined) update.role = args.role;
      if (args.password) {
        update.passwordHash = await hashPassword(args.password);
        // Se cierran sus sesiones abiertas (si es la propia, la web vuelve a entrar con la nueva).
        update.sessionsValidFrom = sessionsCutoff();
      }
      if (typeof args.active === "boolean") update.active = args.active;
      if (typeof args.shared === "boolean") update.shared = args.shared;
      if (typeof args.socialMedia === "boolean") update.socialMedia = args.socialMedia;
      // Cuando se desactiva (no en cada guardado de una ya desactivada): desde ese mes deja de sumar
      // pluses (ver payroll/bonuses.ts). Al reactivarla se quita.
      const unset: Record<string, 1> = {};
      if (args.active === false) {
        const current = await StaffUser.findById(args.id).select("active deactivatedAt").lean();
        if (current && current.active !== false) update.deactivatedAt = new Date();
      } else if (args.active === true) unset.deactivatedAt = 1;
      const updated = await StaffUser.findByIdAndUpdate(args.id, { $set: update, $unset: unset }, { new: true });
      if (!updated) throw new Error("Usuario no encontrado");
      return updated;
    },
    // Cualquier miembro del personal: su propio perfil (nombre y contraseña; el avatar va aparte, por
    // /uploads/avatar o setMyStaffAvatar). Nunca el rol, ni si la cuenta esta activa o es compartida,
    // ni el sueldo: eso es de gestion (updateStaffUser, setStaffPay). Con la propia sesion, no en una
    // compartida usada por otra persona. Cambiar la contraseña pide la actual (la tablet del local
    // puede quedarse con la sesion abierta) y devuelve un token nuevo: las sesiones de antes se cierran.
    updateMyStaffProfile: async (
      _: unknown,
      args: { name?: string | null; currentPassword?: string | null; newPassword?: string | null },
      ctx: GraphQLContext
    ) => {
      const session = requireOwnStaffSession(ctx);
      const account = await StaffUser.findById(session.accountId);
      if (!account) throw new Error("Usuario no encontrado");
      const update: Record<string, unknown> = {};
      if (args.name != null) {
        const name = args.name.trim();
        if (!name || name.length > 120) throw new Error("Escribe tu nombre (hasta 120 caracteres)");
        update.name = name;
      }
      if (args.newPassword) {
        if (args.newPassword.length < 8) throw new Error("La contraseña nueva debe tener al menos 8 caracteres");
        if (!args.currentPassword || !(await bcrypt.compare(args.currentPassword, account.passwordHash))) {
          throw new Error("La contraseña actual no es correcta");
        }
        update.passwordHash = await hashPassword(args.newPassword);
        update.sessionsValidFrom = sessionsCutoff();
      }
      const updated = Object.keys(update).length
        ? await StaffUser.findByIdAndUpdate(account._id, { $set: update }, { new: true })
        : account;
      if (!updated) throw new Error("Usuario no encontrado");
      return { token: signStaffToken(updated, undefined, session.viewAs), staff: updated };
    },
    setStaffPay: async (
      _: unknown,
      args: { id: string; hourlyRateCents?: number | null; overtimeRateCents?: number | null; weeklyHours?: number | null; lastPaidDate?: string | null },
      ctx: GraphQLContext
    ) => {
      requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Usuario no encontrado");
      const set: Record<string, number | string> = {};
      const unset: Record<string, 1> = {};
      const rate = (field: "hourlyRateCents" | "overtimeRateCents", value: number | null | undefined) => {
        if (value === undefined) return;
        if (value === null) return void (unset[field] = 1);
        if (!Number.isInteger(value) || value < 0 || value > 10_000_000) throw new Error("La tarifa por hora no es válida");
        set[field] = value;
      };
      rate("hourlyRateCents", args.hourlyRateCents);
      rate("overtimeRateCents", args.overtimeRateCents);
      if (args.weeklyHours === null) unset.weeklyHours = 1;
      else if (args.weeklyHours !== undefined) {
        if (!(args.weeklyHours >= 1 && args.weeklyHours <= 84)) throw new Error("Las horas por semana deben estar entre 1 y 84");
        set.weeklyHours = Math.round(args.weeklyHours * 4) / 4;
      }
      if (args.lastPaidDate === null) unset.lastPaidDate = 1;
      else if (args.lastPaidDate !== undefined) {
        if (!isValidDate(args.lastPaidDate)) throw new Error("La fecha de la última paga no es válida");
        if (args.lastPaidDate > storeNow(new Date()).date) throw new Error("La fecha de la última paga no puede ser futura");
        set.lastPaidDate = args.lastPaidDate;
      }
      const updated = await StaffUser.findByIdAndUpdate(args.id, { $set: set, $unset: unset }, { new: true });
      if (!updated) throw new Error("Usuario no encontrado");
      return updated;
    },
    deleteStaffUser: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      const staff = requireOwnStaffSession(ctx, ["gestion"]);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Usuario no encontrado");
      if (args.id === staff.id) throw new Error("No puedes borrar tu propia cuenta");
      const records = await staffRecords(args.id);
      if (records.length) {
        throw new Error(`Esta cuenta tiene ${records.join(", ")} a su nombre: no se puede borrar, desactívala`);
      }
      // Su sesion abierta deja de valer sola: el contexto exige que la cuenta exista.
      const deleted = await StaffUser.findByIdAndDelete(args.id);
      if (!deleted) throw new Error("Usuario no encontrado");
      await removeAvatarFile(deleted.avatar, UPLOAD_DIR);
      // Sus turnos son planificacion, no un registro de lo hecho: se van con la cuenta.
      await Shift.deleteMany({ staffId: deleted._id });
      // Sus tareas siguen haciendo falta: pasan a las otras personas asignadas o, sin nadie, a quien pueda.
      await Task.updateMany({ assigneeIds: deleted._id }, { $pull: { assigneeIds: deleted._id } });
      return true;
    },
  },
};
