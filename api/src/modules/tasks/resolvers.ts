import { Types } from "mongoose";
import { GraphQLContext, requireStaff } from "../../graphql/context";
import { TIME_PATTERN } from "../settings/openingHours";
import { storeNow } from "../users/activity";
import { StaffUser } from "../users/model";
import { Task, TaskDoc } from "./model";

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DONE_VISIBLE_DAYS = 14;
const MAX_DONE = 100;

interface TaskInput {
  title: string;
  details?: string | null;
  assigneeIds: string[];
  dependsOnIds: string[];
  dueDate?: string | null;
  dueTime?: string | null;
  important: boolean;
}

function isValidDate(value: string) {
  if (!DATE_PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * Valida lo que llega del formulario. `current`: quienes ya la tenian asignada; pueden seguir aunque
 * su cuenta ya no este activa, para poder editar lo demas.
 */
async function clean(input: TaskInput, current: Types.ObjectId[] = []) {
  const title = input.title.trim();
  if (!title) throw new Error("Escribe que hay que hacer");
  if (title.length > 100) throw new Error("El titulo es demasiado largo");
  const details = input.details?.trim() || undefined;
  if (details && details.length > 1000) throw new Error("Los detalles son demasiado largos");

  const ids = [...new Set(input.assigneeIds)];
  if (!ids.every((id) => Types.ObjectId.isValid(id))) throw new Error("Persona no valida");
  const added = ids.filter((id) => !current.some((c) => c.toString() === id));
  // Solo cuentas propias activas, como en los turnos: una compartida no es una persona.
  const valid = await StaffUser.countDocuments({ _id: { $in: added }, active: { $ne: false }, shared: { $ne: true } });
  if (valid !== added.length) throw new Error("Alguna de esas personas no esta en el personal activo");

  const dueDate = input.dueDate || undefined;
  const dueTime = input.dueTime || undefined;
  if (dueDate && !isValidDate(dueDate)) throw new Error("Fecha no valida");
  if (dueTime && !dueDate) throw new Error("Para poner hora hace falta una fecha");
  if (dueTime && !TIME_PATTERN.test(dueTime)) throw new Error("La hora debe tener el formato HH:MM");

  return { title, details, assigneeIds: ids.map((id) => new Types.ObjectId(id)), dueDate, dueTime, important: input.important };
}

/** Valida las tareas previas: que existan y que no se cierre un circulo (`id`: la que se edita). */
async function cleanDependencies(input: string[], id?: string) {
  const ids = [...new Set(input)];
  if (!ids.every((d) => Types.ObjectId.isValid(d))) throw new Error("Tarea previa no valida");
  if ((await Task.countDocuments({ _id: { $in: ids } })) !== ids.length) throw new Error("Alguna de las tareas previas ya no existe");
  // Hacia atras desde las previas: si se llega a la propia tarea, se esperarian entre ellas.
  const seen = new Set<string>();
  let next = ids;
  while (id && next.length) {
    if (next.includes(id)) throw new Error("Esas tareas se esperarian unas a otras: ninguna se podria hacer");
    next.forEach((d) => seen.add(d));
    const docs = await Task.find({ _id: { $in: next } }).select("dependsOnIds").lean<TaskDoc[]>();
    next = [...new Set(docs.flatMap((d) => (d.dependsOnIds ?? []).map(String)))].filter((d) => !seen.has(d));
  }
  return ids.map((d) => new Types.ObjectId(d));
}

/** La primera sin hacer de esas tareas. */
function firstPending(ids: Types.ObjectId[]) {
  return Task.findOne({ _id: { $in: ids }, doneAt: { $exists: false } }).select("title").lean();
}

async function toGraphql(list: TaskDoc[]) {
  const ids = [...new Set(list.flatMap((t) => t.assigneeIds.map(String)))];
  const staff = await StaffUser.find({ _id: { $in: ids } }).select("name avatar").lean();
  const byId = new Map(staff.map((s) => [s._id.toString(), { id: s._id.toString(), name: s.name, avatar: s.avatar ?? null }]));
  return list.map((t) => ({
    id: t._id.toString(),
    title: t.title,
    details: t.details ?? null,
    assignees: t.assigneeIds
      .flatMap((id) => byId.get(id.toString()) ?? [])
      .sort((a, b) => a.name.localeCompare(b.name, "es")),
    dependsOnIds: (t.dependsOnIds ?? []).map(String),
    dueDate: t.dueDate ?? null,
    dueTime: t.dueTime ?? null,
    important: t.important,
    createdByName: t.createdByName,
    doneAt: t.doneAt?.toISOString() ?? null,
    doneByName: t.doneByName ?? null,
  }));
}

async function actorName(ctx: GraphQLContext) {
  const member = await StaffUser.findById(ctx.staff!.id).select("name").lean();
  return member?.name ?? "Personal";
}

export const tasksResolvers = {
  Query: {
    // Todo el personal las ve todas, como el cuadrante: asi se cubren entre ellos.
    tasks: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      requireStaff(ctx);
      const since = new Date(Date.now() - DONE_VISIBLE_DAYS * 86_400_000);
      const [pending, done] = await Promise.all([
        Task.find({ doneAt: { $exists: false } }).lean<TaskDoc[]>(),
        Task.find({ doneAt: { $gte: since } }).sort({ doneAt: -1 }).limit(MAX_DONE).lean<TaskDoc[]>(),
      ]);
      // Por fecha y hora (sin hora, al final de su dia; sin fecha, al final); a igualdad, lo importante antes.
      const key = (t: TaskDoc) => `${t.dueDate ?? "9999-99-99"} ${t.dueTime ?? "99:99"} ${t.important ? 0 : 1}`;
      pending.sort((a, b) => key(a).localeCompare(key(b)) || a.createdAt.getTime() - b.createdAt.getTime());
      // Las previas ya hechas hace mas tiempo: se ven con las que dependen de ellas.
      const loaded = new Set(done.map((t) => t._id.toString()));
      const missing = pending.flatMap((t) => t.dependsOnIds ?? []).filter((id) => !loaded.has(id.toString()));
      const older = await Task.find({ _id: { $in: missing }, doneAt: { $exists: true } }).sort({ doneAt: -1 }).lean<TaskDoc[]>();
      return toGraphql([...pending, ...done, ...older]);
    },
    dueTasksCount: async (_: unknown, __: unknown, ctx: GraphQLContext) => {
      const staff = requireStaff(ctx);
      // La tablet compartida avisa de lo de todos, no solo de lo de quien tomo el ultimo pedido.
      const shared = await StaffUser.exists({ _id: staff.accountId, shared: true });
      return Task.countDocuments({
        doneAt: { $exists: false },
        dueDate: { $lte: storeNow(new Date()).date },
        ...(shared ? {} : { $or: [{ assigneeIds: new Types.ObjectId(staff.id) }, { assigneeIds: { $size: 0 } }] }),
      });
    },
  },
  Mutation: {
    createTask: async (_: unknown, args: { input: TaskInput }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const created = await Task.create({
        ...(await clean(args.input)),
        dependsOnIds: await cleanDependencies(args.input.dependsOnIds),
        createdByName: await actorName(ctx),
      });
      return (await toGraphql([created.toObject() as TaskDoc]))[0];
    },
    updateTask: async (_: unknown, args: { id: string; input: TaskInput }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const task = Types.ObjectId.isValid(args.id) ? await Task.findById(args.id) : null;
      if (!task) throw new Error("Tarea no encontrada");
      const dependsOnIds = await cleanDependencies(args.input.dependsOnIds, args.id);
      if (task.doneAt && (await firstPending(dependsOnIds))) throw new Error("Esta tarea ya esta hecha: no puede ir despues de una pendiente");
      // Lo que llega undefined (detalles, fecha, hora) se quita del documento.
      task.set({ ...(await clean(args.input, task.assigneeIds)), dependsOnIds, updatedAt: new Date() });
      await task.save();
      return (await toGraphql([task.toObject() as TaskDoc]))[0];
    },
    deleteTask: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      requireStaff(ctx, ["gestion"]);
      const deleted = Types.ObjectId.isValid(args.id) ? await Task.findByIdAndDelete(args.id).lean() : null;
      if (!deleted) throw new Error("Tarea no encontrada");
      // Se conserva el orden: lo que iba despues de ella va ahora despues de lo que tenia delante.
      await Task.updateMany({ dependsOnIds: deleted._id }, { $addToSet: { dependsOnIds: { $each: deleted.dependsOnIds ?? [] } } });
      await Task.updateMany({ dependsOnIds: deleted._id }, { $pull: { dependsOnIds: deleted._id } });
      return true;
    },
    setTaskDone: async (_: unknown, args: { id: string; done: boolean }, ctx: GraphQLContext) => {
      requireStaff(ctx);
      if (!Types.ObjectId.isValid(args.id)) throw new Error("Tarea no encontrada");
      if (args.done) {
        const current = await Task.findById(args.id).select("dependsOnIds").lean<TaskDoc>();
        const before = await firstPending(current?.dependsOnIds ?? []);
        if (before) throw new Error(`Antes hay que hacer «${before.title}»`);
        // Si otra persona la acaba de marcar, se queda a nombre de la primera.
        await Task.updateOne(
          { _id: args.id, doneAt: { $exists: false } },
          { $set: { doneAt: new Date(), doneByName: await actorName(ctx), updatedAt: new Date() } }
        );
      } else {
        const after = await Task.findOne({ dependsOnIds: args.id, doneAt: { $exists: true } }).select("title").lean();
        if (after) throw new Error(`Ya se hizo «${after.title}», que iba después: devuelve antes esa a pendientes`);
        await Task.updateOne({ _id: args.id }, { $unset: { doneAt: 1, doneByName: 1 }, $set: { updatedAt: new Date() } });
      }
      const task = await Task.findById(args.id).lean<TaskDoc>();
      if (!task) throw new Error("Tarea no encontrada");
      return (await toGraphql([task]))[0];
    },
  },
};
