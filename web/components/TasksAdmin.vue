<template>
  <!-- Tareas del personal: que hay que hacer, quien y para cuando. Todos las ven y las dan por
       hechas; solo gestion las crea, cambia y borra. -->
  <section class="tasks wide-head">
    <ClientOnly>
      <Teleport to="#staff-hero-actions">
        <button v-if="canEdit" class="button" type="button" @click="openCreate">+ Tarea</button>
      </Teleport>
    </ClientOnly>

    <!-- En una cuenta compartida no hay "mias": se ven las de todos -->
    <SegmentedControl
      v-if="!staff?.shared"
      v-model="scope"
      aria-label="Qué tareas se ven"
      :options="[{ value: 'mias', label: 'Mías', icon: User }, { value: 'todas', label: 'Todas', icon: Users }]"
    />

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <p v-else-if="loadError && !tasks.length" class="error" role="alert">No se pudieron cargar las tareas.</p>
    <p v-if="loading && !tasks.length" class="muted">Cargando las tareas…</p>
    <EmptyState v-else-if="!loadError && !pending.length" :icon="ListTodo" :title="scope === 'mias' && !staff?.shared ? 'No tienes tareas pendientes' : 'No hay tareas pendientes'" />

    <section v-for="group in groups" :key="group.id" class="group">
      <h2 class="group-title" :class="{ late: group.id === 'atrasadas' }">{{ group.label }} ({{ group.count }})</h2>
      <div class="group-body">
        <ul v-if="group.singles.length" class="task-list">
          <li v-for="task in group.singles" :key="task.id"><TaskCard v-bind="cardProps(task)" v-on="cardEvents(task)" /></li>
        </ul>
        <!-- Las que dependen unas de otras, juntas y unidas por lineas -->
        <TaskChain v-for="chain in group.chains" :key="chain[0].id" :tasks="chain">
          <template #default="{ task }"><TaskCard v-bind="cardProps(task)" v-on="cardEvents(task)" /></template>
        </TaskChain>
      </div>
    </section>

    <CollapsibleGroup v-if="done.length" v-model:open="doneOpen" title="Hechas en los últimos 14 días">
      <template #meta>{{ done.length }}</template>
      <ul class="task-list done-list">
        <li v-for="task in done" :key="task.id"><TaskCard v-bind="cardProps(task)" v-on="cardEvents(task)" /></li>
      </ul>
    </CollapsibleGroup>

    <!-- Cuenta compartida: la tarea queda a nombre de quien la ha hecho -->
    <StaffActingPicker v-if="pendingDone" title="¿Quién la ha hecho?" back-label="Volver" @chosen="onDoneBy" @cancel="pendingDone = null" />

    <EditorDialog :open="editorOpen" :title="form.id ? 'Editar tarea' : 'Nueva tarea'" narrow :busy="saving" :dirty="dirty" @close="editorOpen = false">
      <form class="task-form" @submit.prevent="save">
        <input v-model="form.title" type="text" maxlength="100" placeholder="¿Qué hay que hacer?" aria-label="Qué hay que hacer" autocomplete="off" required />
        <textarea v-model="form.details" rows="2" maxlength="1000" placeholder="Detalles (opcional)" aria-label="Detalles" />

        <div class="field">
          <span id="task-people-label" class="muted">{{ form.assigneeIds.length ? "Para" : "Para quien pueda, o elige a una o varias personas" }}</span>
          <div class="person-picks" role="group" aria-labelledby="task-people-label">
            <button
              v-for="p in pickable"
              :key="p.id"
              type="button"
              class="person-pick"
              :class="{ on: form.assigneeIds.includes(p.id) }"
              :aria-pressed="form.assigneeIds.includes(p.id)"
              @click="togglePerson(p.id)"
            >
              <UserAvatar :avatar="p.avatar" :name="p.name" :size="40" />
              <span class="person-pick-name">{{ p.name }}</span>
            </button>
          </div>
        </div>

        <div class="chips">
          <button v-for="q in quickDates" :key="q.label" type="button" class="chip" :class="{ on: form.dueDate === q.date }" :aria-pressed="form.dueDate === q.date" @click="form.dueDate = q.date">
            {{ q.label }}
          </button>
          <button type="button" class="chip important-chip" :class="{ on: form.important }" :aria-pressed="form.important" @click="form.important = !form.important">
            <Flame :size="16" :stroke-width="1.8" aria-hidden="true" /> Importante
          </button>
        </div>
        <div class="when">
          <label class="field">
            <span class="muted">Fecha</span>
            <input v-model="form.dueDate" type="date" />
          </label>
          <label class="field">
            <span class="muted">Hora (opcional)</span>
            <input v-model="form.dueTime" type="time" :disabled="!form.dueDate" />
          </label>
        </div>

        <!-- Tareas previas: hasta que no esten hechas, esta no se puede marcar -->
        <div v-if="candidates.length || form.dependsOnIds.length" class="field">
          <span class="muted">Antes hay que hacer</span>
          <span v-for="id in form.dependsOnIds" :key="id" class="previous">
            <Link2 :size="16" :stroke-width="1.8" aria-hidden="true" />
            <span class="previous-title">{{ byId.get(id)?.title ?? "Tarea" }}</span>
            <button type="button" :aria-label="`Quitar «${byId.get(id)?.title}»`" title="Quitar" @click="form.dependsOnIds = form.dependsOnIds.filter((d) => d !== id)">
              <X :size="16" :stroke-width="2" aria-hidden="true" />
            </button>
          </span>
          <select v-if="candidates.length" v-model="previousPick" aria-label="Añadir una tarea que va antes">
            <option value="">{{ form.dependsOnIds.length ? "Añadir otra…" : "Ninguna (elige una tarea)" }}</option>
            <option v-for="t in candidates" :key="t.id" :value="t.id">{{ t.title }}</option>
          </select>
        </div>

        <p v-if="formError" class="error" role="alert">{{ formError }}</p>

        <div v-if="confirmingDelete" class="actions">
          <span class="muted confirm-text">¿Borrar esta tarea?</span>
          <button class="button secondary delete" type="button" :disabled="saving" @click="remove">Sí, borrar</button>
          <button class="button secondary" type="button" :disabled="saving" @click="confirmingDelete = false">No</button>
        </div>
        <div v-else class="actions">
          <button class="button" type="submit" :disabled="saving || !form.title.trim()">{{ saving ? "Guardando…" : form.id ? "Guardar" : "Crear tarea" }}</button>
          <button class="button secondary" type="button" :disabled="saving" @click="editorOpen = false">Cancelar</button>
          <button v-if="form.id" class="button secondary delete delete-icon" type="button" :disabled="saving" aria-label="Borrar tarea" title="Borrar tarea" @click="confirmingDelete = true">
            <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
          </button>
        </div>
        <p v-if="form.createdByName" class="muted created">Creada por {{ form.createdByName }}</p>
      </form>
    </EditorDialog>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Flame, Link2, ListTodo, Trash2, User, Users, X } from "lucide-vue-next";
import CollapsibleGroup from "~/components/CollapsibleGroup.vue";
import EditorDialog from "~/components/EditorDialog.vue";
import EmptyState from "~/components/EmptyState.vue";
import SegmentedControl from "~/components/SegmentedControl.vue";
import StaffActingPicker from "~/components/StaffActingPicker.vue";
import TaskCard from "~/components/TaskCard.vue";
import TaskChain from "~/components/TaskChain.vue";
import UserAvatar from "~/components/UserAvatar.vue";
import { ACTING_STAFF_OPTIONS, useStaffAuth, type StaffPerson } from "~/composables/useAuth";
import { useStoreTime } from "~/composables/useStoreTime";
import { dependentsOf, linkedGroups, type Task } from "~/composables/useTaskGraph";

const TASK_FIELDS = `id title details assignees { id name avatar } dependsOnIds dueDate dueTime important createdByName doneAt doneByName`;
const TASKS_QUERY = gql`query Tasks { tasks { ${TASK_FIELDS} } }`;
const CREATE_TASK = gql`mutation CreateTask($input: TaskInput!) { createTask(input: $input) { id } }`;
const UPDATE_TASK = gql`mutation UpdateTask($id: ID!, $input: TaskInput!) { updateTask(id: $id, input: $input) { id } }`;
const DELETE_TASK = gql`mutation DeleteTask($id: ID!) { deleteTask(id: $id) }`;
const SET_TASK_DONE = gql`mutation SetTaskDone($id: ID!, $done: Boolean!) { setTaskDone(id: $id, done: $done) { ${TASK_FIELDS} } }`;

const { staff } = useStaffAuth();
const canEdit = computed(() => staff.value?.role === "gestion");
// Hasta que se elija, segun el rol (la sesion puede llegar despues de pintar la pantalla).
const chosenScope = ref<"mias" | "todas" | null>(null);
const scope = computed({
  get: () => chosenScope.value ?? (canEdit.value ? "todas" : "mias"),
  set: (value) => (chosenScope.value = value),
});

// Las marca cualquiera desde cualquier dispositivo: se refrescan cada minuto.
const { result, loading, error: loadError, refetch } = useQuery<{ tasks: Task[] }>(TASKS_QUERY, null, {
  fetchPolicy: "cache-and-network",
  pollInterval: 60_000,
});
const tasks = computed(() => result.value?.tasks ?? []);
const byId = computed(() => new Map(tasks.value.map((t) => [t.id, t])));
const pendingBefore = (task: Task) => task.dependsOnIds.flatMap((id) => byId.value.get(id) ?? []).filter((t) => !t.doneAt);

const isShown = (t: Task) =>
  !!staff.value?.shared || scope.value === "todas" || !t.assignees.length || t.assignees.some((p) => p.id === staff.value?.id);
// Cada tarea suelta es un grupo de una. Las enlazadas se ven enteras (tambien lo ya hecho y lo de
// otras personas) mientras quede pendiente alguna de las que toca ver.
const linked = computed(() => linkedGroups(tasks.value));
const shownGroups = computed(() => linked.value.filter((g) => g.some((t) => !t.doneAt && isShown(t))));
const pending = computed(() => shownGroups.value.flat().filter((t) => !t.doneAt));
const done = computed(() => {
  const inChain = new Set(shownGroups.value.flat().map((t) => t.id));
  return tasks.value.filter((t) => t.doneAt && isShown(t) && !inChain.has(t.id));
});
const doneOpen = ref(false);

// ---------- Fechas (calendario de la tienda) ----------
const { toStoreInput, formatDateTime } = useStoreTime();
// La tablet se queda abierta de un dia para otro: "hoy" se pone al dia cada minuto.
const now = ref(toStoreInput(new Date()));
let clock: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  clock = setInterval(() => (now.value = toStoreInput(new Date())), 60_000);
});
onBeforeUnmount(() => clearInterval(clock));
const today = computed(() => now.value.slice(0, 10));
function addDays(date: string, n: number) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const tomorrow = computed(() => addDays(today.value, 1));

/** Paso su dia o, si es de hoy y tiene hora, su hora. */
function isLate(task: Task) {
  return !!task.dueDate && `${task.dueDate}T${task.dueTime ?? "99:99"}` < now.value;
}
function dueLabel(task: Task) {
  const date = task.dueDate!;
  const day =
    date === today.value ? "Hoy"
    : date === tomorrow.value ? "Mañana"
    : date === addDays(today.value, -1) ? "Ayer"
    : new Date(`${date}T12:00:00Z`).toLocaleDateString("es-ES", {
        timeZone: "UTC",
        weekday: "short",
        day: "numeric",
        month: "short",
        ...(date.slice(0, 4) === today.value.slice(0, 4) ? {} : { year: "numeric" }),
      });
  return task.dueTime ? `${day}, ${task.dueTime.replace(/^0/, "")}` : day;
}

function sectionOf(task: Task) {
  if (isLate(task)) return 0;
  if (!task.dueDate) return 3;
  return task.dueDate === today.value ? 1 : 2;
}
// Ya vienen ordenadas de la API por fecha y hora. Las enlazadas van donde la mas urgente de ellas.
const groups = computed(() => {
  const sections = [
    { id: "atrasadas", label: "Atrasadas" },
    { id: "hoy", label: "Hoy" },
    { id: "proximas", label: "Próximas" },
    { id: "sin-fecha", label: "Sin fecha" },
  ].map((g) => ({ ...g, count: 0, singles: [] as Task[], chains: [] as Task[][] }));
  for (const group of shownGroups.value) {
    const open = group.filter((t) => !t.doneAt);
    const first = Math.min(...open.map(sectionOf));
    const section = sections[first];
    // Solo las que son de este apartado: enlazadas a ellas se ven tambien las de otros dias
    section.count += open.filter((t) => sectionOf(t) === first).length;
    if (group.length > 1) section.chains.push(group);
    else section.singles.push(group[0]);
  }
  return sections.filter((g) => g.count);
});

function cardProps(task: Task) {
  return {
    task,
    dueLabel: task.dueDate ? dueLabel(task) : "",
    late: isLate(task),
    waitingFor: pendingBefore(task).map((t) => t.title),
    busy: busy.value.has(task.id),
    canEdit: canEdit.value,
  };
}
function cardEvents(task: Task) {
  return { toggle: () => (task.doneAt ? setDone(task, false) : askDone(task)), edit: () => openEdit(task) };
}

// ---------- Dar por hecha ----------
// El contador del menu (pagina del panel) se vuelve a pedir con cada cambio.
const refresh = { refetchQueries: ["DueTasksCount"] };
const { mutate: setDoneMutation } = useMutation(SET_TASK_DONE, refresh);
const busy = ref(new Set<string>());
const error = ref("");
const pendingDone = ref<Task | null>(null);

function askDone(task: Task) {
  if (staff.value?.shared) pendingDone.value = task;
  else setDone(task, true);
}
function onDoneBy() {
  const task = pendingDone.value;
  pendingDone.value = null;
  if (task) setDone(task, true);
}
async function setDone(task: Task, value: boolean) {
  busy.value = new Set(busy.value).add(task.id);
  error.value = "";
  try {
    await setDoneMutation({ id: task.id, done: value });
    await refetch();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo guardar";
    window.scrollTo({ top: 0, behavior: "smooth" });
  } finally {
    const next = new Set(busy.value);
    next.delete(task.id);
    busy.value = next;
  }
}

// ---------- Crear, editar y borrar ----------
const { result: peopleResult } = useQuery<{ actingStaffOptions: StaffPerson[] }>(ACTING_STAFF_OPTIONS, null, { fetchPolicy: "cache-and-network" });
const { mutate: createTask } = useMutation(CREATE_TASK, refresh);
const { mutate: updateTask } = useMutation(UPDATE_TASK, refresh);
const { mutate: deleteTask } = useMutation(DELETE_TASK, refresh);

const emptyForm = () => ({ id: "", title: "", details: "", assigneeIds: [] as string[], dependsOnIds: [] as string[], dueDate: "", dueTime: "", important: false, createdByName: "" });
const form = reactive(emptyForm());
const editorOpen = ref(false);
const saving = ref(false);
const formError = ref("");
const confirmingDelete = ref(false);
const initial = ref("");
const dirty = computed(() => JSON.stringify(form) !== initial.value);
/** Quien ya la tenia asignada, aunque su cuenta ya no este activa. */
const editingAssignees = ref<StaffPerson[]>([]);
const pickable = computed(() => {
  const active = peopleResult.value?.actingStaffOptions ?? [];
  return [...active, ...editingAssignees.value.filter((p) => !active.some((a) => a.id === p.id))];
});
const quickDates = computed(() => [
  { label: "Hoy", date: today.value },
  { label: "Mañana", date: tomorrow.value },
  { label: "Sin fecha", date: "" },
]);

function openEditor(values: Partial<ReturnType<typeof emptyForm>>, assignees: StaffPerson[] = []) {
  Object.assign(form, emptyForm(), values);
  editingAssignees.value = assignees;
  initial.value = JSON.stringify(form);
  formError.value = "";
  confirmingDelete.value = false;
  editorOpen.value = true;
}
function openCreate() {
  openEditor({ dueDate: today.value });
}
function openEdit(task: Task) {
  openEditor(
    {
      id: task.id,
      title: task.title,
      details: task.details ?? "",
      assigneeIds: task.assignees.map((p) => p.id),
      dependsOnIds: [...task.dependsOnIds],
      dueDate: task.dueDate ?? "",
      dueTime: task.dueTime ?? "",
      important: task.important,
      createdByName: task.createdByName,
    },
    task.assignees
  );
}
function togglePerson(id: string) {
  form.assigneeIds = form.assigneeIds.includes(id) ? form.assigneeIds.filter((x) => x !== id) : [...form.assigneeIds, id];
}

// Pueden ir antes las pendientes que no esperan (ni de lejos) a esta: se esperarian una a otra.
const candidates = computed(() => {
  const after = form.id ? dependentsOf(form.id, tasks.value) : new Set<string>();
  return tasks.value.filter((t) => !t.doneAt && t.id !== form.id && !after.has(t.id) && !form.dependsOnIds.includes(t.id));
});
const previousPick = ref("");
watch(previousPick, async (id) => {
  if (!id) return;
  form.dependsOnIds = [...form.dependsOnIds, id];
  await nextTick();
  previousPick.value = "";
});

async function submit(action: () => Promise<unknown>, fallback: string) {
  if (saving.value) return;
  saving.value = true;
  formError.value = "";
  try {
    await action();
    editorOpen.value = false;
    await refetch();
  } catch (err: any) {
    formError.value = err?.message ?? fallback;
  } finally {
    saving.value = false;
  }
}
function save() {
  const input = {
    title: form.title.trim(),
    details: form.details.trim() || null,
    assigneeIds: form.assigneeIds,
    dependsOnIds: form.dependsOnIds,
    dueDate: form.dueDate || null,
    dueTime: (form.dueDate && form.dueTime) || null,
    important: form.important,
  };
  return submit(() => (form.id ? updateTask({ id: form.id, input }) : createTask({ input })), "No se pudo guardar");
}
function remove() {
  return submit(() => deleteTask({ id: form.id }), "No se pudo borrar");
}
</script>

<style scoped>
.tasks { display: flex; flex-direction: column; gap: 16px; container-type: inline-size; }
.error { margin: 0; color: var(--danger); }
.group-title { margin: 0 0 8px; font-size: 16px; }
.late { color: var(--danger); }

.task-list > li { display: grid; min-width: 0; }
.task-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.group-body { display: grid; gap: 12px; }
.done-list { margin-top: 8px; }

/* Tablet y pantallas anchas: en columnas, para no hacer scroll */
@container (min-width: 640px) {
  .task-list { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container (min-width: 1000px) {
  .task-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}

.task-form { display: flex; flex-direction: column; gap: 12px; padding-bottom: 18px; }
.task-form input, .task-form textarea { width: 100%; min-width: 0; }
.task-form textarea { resize: vertical; }
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.when { display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr); gap: 10px; }
.when input:disabled { opacity: 0.45; }
.person-picks { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 6px; }
.person-pick {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 6px 4px;
  border: 1px solid var(--field-border);
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  font: inherit;
  cursor: pointer;
}
.person-pick.on { border-color: var(--accent); background: var(--accent-soft); color: var(--on-accent-soft); box-shadow: inset 0 0 0 1px var(--accent); }
.person-pick-name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 600; }
.previous { display: flex; align-items: center; gap: 8px; padding-left: 10px; border: 1px solid var(--accent); border-radius: 8px; font-size: 14px; }
.previous svg { flex-shrink: 0; }
.previous-title { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.previous button { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border: none; background: none; color: var(--text-muted); cursor: pointer; }
.previous button:hover { color: var(--danger); }
.task-form select { width: 100%; min-width: 0; }
.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 40px;
  padding: 6px 12px;
  border: 1px solid var(--field-border);
  border-radius: 999px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}
.chip.on { border-color: var(--accent); background: var(--accent-soft); color: var(--on-accent-soft); }
.important-chip { margin-left: auto; }
.important-chip.on { border-color: var(--danger); background: var(--danger); color: var(--on-danger); }
.person-pick:focus-visible, .chip:focus-visible, .previous button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.confirm-text { margin-right: auto; }
.delete-icon { margin-left: auto; }
.created { margin: 0; font-size: 13px; }
</style>
