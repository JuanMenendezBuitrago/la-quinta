/** Tareas del personal: permisos, orden, a quien avisan y quien las hace. */
import { api, BARRA, GESTION, usarLocal } from "./local";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { StaffUser } from "../src/modules/users/model";
import { storeNow } from "../src/modules/users/activity";
import { Task } from "../src/modules/tasks/model";

usarLocal();
beforeEach(async () => {
  await Task.deleteMany({});
  await StaffUser.deleteMany({});
});

const hoy = () => storeNow(new Date()).date;
let n = 0;
const persona = async (extra = {}) =>
  (await StaffUser.create({ name: `Persona ${++n}`, email: `p${n}@example.test`, passwordHash: "x", role: "barra", ...extra })).id as string;
const input = (cambios = {}) => ({ title: "Limpiar", assigneeIds: [] as string[], dependsOnIds: [] as string[], important: false, ...cambios });
const crear = (cambios = {}, quien: Parameters<typeof api>[0] = GESTION) =>
  api(quien, `mutation($input: TaskInput!) { createTask(input: $input) { id title dueDate assignees { id } } }`, { input: input(cambios) });
const cambiar = (id: string, cambios = {}) =>
  api(GESTION, `mutation($id: ID!, $input: TaskInput!) { updateTask(id: $id, input: $input) { details dueDate dueTime assignees { id } } }`, { id, input: input(cambios) });
const lista = () => api<any[]>(BARRA, `{ tasks { title doneAt doneByName } }`);
const hecha = (id: string, done: boolean) => api(BARRA, `mutation($id: ID!, $done: Boolean!) { setTaskDone(id: $id, done: $done) { doneAt doneByName } }`, { id, done });

test("solo gestion crea, cambia y borra; barra la da por hecha y la devuelve", async () => {
  await assert.rejects(crear({}, BARRA), /permiso/);
  const { id } = await crear();
  await assert.rejects(api(BARRA, `mutation($id: ID!) { deleteTask(id: $id) }`, { id }), /permiso/);
  const t = await hecha(id, true);
  assert.ok(t.doneAt && t.doneByName);
  assert.equal((await hecha(id, false)).doneAt, null);
  assert.equal(await api(GESTION, `mutation($id: ID!) { deleteTask(id: $id) }`, { id }), true);
});

test("ordenadas por fecha y hora; sin fecha, al final", async () => {
  await crear({ title: "sin fecha" });
  await crear({ title: "dia", dueDate: "2030-01-02" });
  await crear({ title: "importante", dueDate: "2030-01-02", important: true });
  await crear({ title: "hora", dueDate: "2030-01-02", dueTime: "09:00" });
  await crear({ title: "antes", dueDate: "2030-01-01" });
  assert.deepEqual((await lista()).map((t) => t.title), ["antes", "hora", "importante", "dia", "sin fecha"]);
});

test("las personas de una tarea salen por orden alfabetico, sin contar tildes ni mayusculas", async () => {
  const ids: string[] = [];
  for (const name of ["Zoe", "bruno", "Álvaro", "Carla"]) ids.push(await persona({ name }));
  await crear({ assigneeIds: ids });
  const [t] = await api<any[]>(BARRA, `{ tasks { assignees { name } } }`);
  assert.deepEqual(t.assignees.map((p: any) => p.name), ["Álvaro", "bruno", "Carla", "Zoe"]);
});

test("valida personas, fecha y hora; al editar se puede vaciar lo opcional", async () => {
  await assert.rejects(crear({ title: "  " }), /Escribe/);
  await assert.rejects(crear({ dueDate: "2030-02-30" }), /Fecha/);
  await assert.rejects(crear({ dueTime: "09:00" }), /fecha/);
  await assert.rejects(crear({ assigneeIds: [await persona({ shared: true })] }), /activo/);
  const p = await persona();
  const { id } = await crear({ assigneeIds: [p], details: "x", dueDate: "2030-01-01", dueTime: "09:00" });
  // Quien ya la tenia sigue, aunque se desactive su cuenta; de nuevas, no.
  await StaffUser.updateOne({ _id: p }, { active: false });
  assert.deepEqual(JSON.parse(JSON.stringify(await cambiar(id, { assigneeIds: [p] }))), { details: null, dueDate: null, dueTime: null, assignees: [{ id: p }] });
  await assert.rejects(crear({ assigneeIds: [p] }), /activo/);
});

test("el contador: hasta hoy, sin hacer, y propias o de quien pueda", async () => {
  const cuenta = () => api<number>(BARRA, `{ dueTasksCount }`);
  await crear({ dueDate: hoy() });
  await crear({ dueDate: "2020-01-01" });
  await crear({ dueDate: "2999-01-01" });
  await crear();
  await crear({ dueDate: hoy(), assigneeIds: [await persona()] });
  assert.equal(await cuenta(), 2);
});

test("dependencias: se hacen en orden y se deshacen al reves", async () => {
  const a = await crear({ title: "A" });
  const b = await crear({ title: "B", dependsOnIds: [a.id] });
  await assert.rejects(hecha(b.id, true), /Antes hay que hacer «A»/);
  await hecha(a.id, true);
  assert.ok((await hecha(b.id, true)).doneAt);
  await assert.rejects(hecha(a.id, false), /«B»/);
  await hecha(b.id, false);
  assert.equal((await hecha(a.id, false)).doneAt, null);
});

test("dependencias: sin circulos, y al borrar la de en medio se conserva el orden", async () => {
  const a = await crear({ title: "A" });
  const b = await crear({ title: "B", dependsOnIds: [a.id] });
  const c = await crear({ title: "C", dependsOnIds: [b.id] });
  await assert.rejects(cambiar(a.id, { dependsOnIds: [a.id] }), /unas a otras/);
  await assert.rejects(cambiar(a.id, { dependsOnIds: [c.id] }), /unas a otras/);
  await api(GESTION, `mutation($id: ID!) { deleteTask(id: $id) }`, { id: b.id });
  assert.deepEqual((await Task.findById(c.id).lean())!.dependsOnIds.map(String), [a.id]);
  await assert.rejects(crear({ dependsOnIds: [b.id] }), /ya no existe/);
});

test("una previa hecha hace tiempo se sigue viendo mientras alguna dependa de ella", async () => {
  const a = await crear({ title: "A" });
  await crear({ title: "B", dependsOnIds: [a.id] });
  await Task.updateOne({ _id: a.id }, { doneAt: new Date("2020-01-01"), doneByName: "x" });
  assert.deepEqual((await lista()).map((t) => t.title), ["B", "A"]);
});
