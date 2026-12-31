<template>
  <!-- Gastos operativos: lo que cuesta tener abierto el local un mes (gastos fijos y sueldos), y lo que
       sale por dia y por hora de apertura. Solo gestion, con su propia cuenta: lleva sueldos. -->
  <section class="operating wide-head">
    <ClientOnly>
      <Teleport to="#staff-hero-actions">
        <button class="button" type="button" @click="openEditor()">+ Gasto fijo</button>
      </Teleport>
    </ClientOnly>

    <div class="period">
      <button class="nav" type="button" aria-label="Mes anterior" @click="shiftMonth(-1)"><ChevronLeft :size="20" :stroke-width="2" aria-hidden="true" /></button>
      <strong class="period-label">{{ monthLabel }}</strong>
      <button class="nav" type="button" aria-label="Mes siguiente" @click="shiftMonth(1)"><ChevronRight :size="20" :stroke-width="2" aria-hidden="true" /></button>
      <button v-if="month !== currentMonth" class="link-button" type="button" @click="month = currentMonth">Este mes</button>
    </div>

    <p v-if="error" class="error" role="alert">No se pudieron cargar los gastos operativos.</p>
    <p v-else-if="!s" class="muted">Calculando…</p>

    <template v-if="s">
      <div class="tiles" :class="{ stale: loading }">
        <div class="card tile main">
          <span class="muted">Al mes</span>
          <strong class="tabular-nums">{{ formatPrice(s.totalCents) }}</strong>
          <span class="muted tabular-nums">{{ formatPrice(s.fixedCents) }} fijos + {{ formatPrice(s.wagesCents) }} sueldos</span>
        </div>
        <div class="card tile">
          <span class="muted">Por día abierto</span>
          <strong class="tabular-nums">{{ s.perDayCents == null ? "—" : formatPrice(s.perDayCents) }}</strong>
          <span class="muted">{{ s.openDays }} {{ s.openDays === 1 ? "día" : "días" }} según el horario</span>
        </div>
        <div class="card tile">
          <span class="muted">Por hora abierta</span>
          <strong class="tabular-nums">{{ s.perHourCents == null ? "—" : formatPrice(s.perHourCents) }}</strong>
          <span class="muted">{{ formatHours(s.openMinutes) }} al mes</span>
        </div>
      </div>
      <p v-if="missingRates" class="warn note" role="status">El total se queda corto: {{ missingRates === 1 ? "a 1 persona con turnos le falta" : `a ${missingRates} personas con turnos les falta` }} la tarifa por hora (Personal › Sueldo).</p>
      <p class="muted note">No incluye lo que se compra para vender (insumos) ni los gastos apuntados en el cierre de caja.</p>

      <div class="columns" :class="{ stale: loading }">
        <section class="card block" aria-labelledby="fixed-title">
          <h2 id="fixed-title"><span>Gastos fijos</span><span class="tabular-nums">{{ formatPrice(s.fixedCents) }}</span></h2>
          <EmptyState v-if="!s.costs.length" :icon="Receipt" title="Aún no hay gastos fijos" compact>Alquiler, internet, contador, seguros…</EmptyState>
          <ul v-else class="rows">
            <li v-for="c in s.costs" :key="c.id">
              <button type="button" class="row" :aria-label="`Editar ${c.name}`" @click="openEditor(c)">
                <span class="row-text">
                  <strong>{{ c.name }}</strong>
                  <span class="muted">{{ CATEGORY_LABELS[c.category] }}<template v-if="c.frequency !== 'MES'"> · {{ formatPrice(c.amountCents) }} {{ FREQUENCY_LABELS[c.frequency].toLowerCase() }}</template></span>
                </span>
                <strong class="tabular-nums">{{ formatPrice(c.monthlyCents) }}</strong>
                <Pencil :size="16" :stroke-width="1.8" class="muted" aria-hidden="true" />
              </button>
            </li>
          </ul>
        </section>

        <section class="card block" aria-labelledby="wages-title">
          <h2 id="wages-title"><span>Sueldos</span><span class="tabular-nums">{{ formatPrice(s.wagesCents) }}</span></h2>
          <EmptyState v-if="!s.wages.length" :icon="Users" title="Nadie tiene turnos este mes" compact />
          <ul v-else class="rows">
            <li v-for="w in s.wages" :key="w.staffId" class="row">
              <UserAvatar :avatar="w.avatar" :name="w.name" :size="32" />
              <span class="row-text">
                <strong>{{ w.name }}</strong>
                <span class="muted tabular-nums">{{ formatHours(w.minutes) }}<template v-if="w.bonusesCents"> · {{ formatPrice(w.bonusesCents) }} en pluses</template></span>
                <span v-if="w.missingRate" class="warn">Sin tarifa por hora: sus horas no se suman</span>
              </span>
              <strong class="tabular-nums">{{ formatPrice(w.totalCents) }}</strong>
            </li>
          </ul>
          <p class="muted note">Turnos del mes{{ month >= currentMonth ? ", también los programados," : "" }} y pluses. La tarifa de cada persona se pone en Personal.</p>
        </section>
      </div>
    </template>

    <EditorDialog :open="editorOpen" :title="form.id ? 'Editar gasto fijo' : 'Nuevo gasto fijo'" narrow :busy="saving" :dirty="dirty" @close="editorOpen = false">
      <form class="cost-form" @submit.prevent="save">
        <input v-model="form.name" type="text" maxlength="80" placeholder="Alquiler, internet, contador…" aria-label="Nombre del gasto" autocomplete="off" required />
        <div class="pair">
          <label class="field">
            <span class="muted">Importe</span>
            <span class="money"><span aria-hidden="true">$</span><input v-model="form.amount" type="number" inputmode="numeric" min="1" max="100000000" step="1" required /></span>
          </label>
          <label class="field">
            <span class="muted">Se paga</span>
            <select v-model="form.frequency"><option v-for="(label, id) in FREQUENCY_LABELS" :key="id" :value="id">{{ label }}</option></select>
          </label>
        </div>
        <label class="field">
          <span class="muted">Categoría</span>
          <select v-model="form.category"><option v-for="(label, id) in CATEGORY_LABELS" :key="id" :value="id">{{ label }}</option></select>
        </label>
        <p v-if="form.category === 'PERSONAL'" class="muted note">Los sueldos ya se calculan con los turnos: apunta aquí solo lo demás (seguridad social, dotación…).</p>
        <p v-if="formError" class="error" role="alert">{{ formError }}</p>
        <div v-if="confirmingDelete" class="actions">
          <span class="muted confirm-text">¿Borrar este gasto fijo?</span>
          <button class="button secondary delete" type="button" :disabled="saving" @click="remove">Sí, borrar</button>
          <button class="button secondary" type="button" :disabled="saving" @click="confirmingDelete = false">No</button>
        </div>
        <div v-else class="actions">
          <button class="button" type="submit" :disabled="saving">{{ saving ? "Guardando…" : "Guardar" }}</button>
          <button class="button secondary" type="button" :disabled="saving" @click="editorOpen = false">Cancelar</button>
          <button v-if="form.id" class="button secondary delete delete-icon" type="button" :disabled="saving" aria-label="Borrar gasto fijo" title="Borrar gasto fijo" @click="confirmingDelete = true">
            <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
          </button>
        </div>
      </form>
    </EditorDialog>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { ChevronLeft, ChevronRight, Pencil, Receipt, Trash2, Users } from "lucide-vue-next";
import EditorDialog from "~/components/EditorDialog.vue";
import EmptyState from "~/components/EmptyState.vue";
import UserAvatar from "~/components/UserAvatar.vue";
import { useStoreTime } from "~/composables/useStoreTime";

const CATEGORY_LABELS = {
  ALQUILER: "Alquiler",
  SERVICIOS: "Servicios",
  PERSONAL: "Personal (aparte del sueldo)",
  IMPUESTOS: "Impuestos y licencias",
  MANTENIMIENTO: "Mantenimiento",
  OTROS: "Otros",
};
const FREQUENCY_LABELS = {
  SEMANA: "Cada semana",
  QUINCENA: "Cada quincena",
  MES: "Cada mes",
  BIMESTRE: "Cada dos meses",
  TRIMESTRE: "Cada trimestre",
  SEMESTRE: "Cada semestre",
  ANUAL: "Cada año",
};
type Category = keyof typeof CATEGORY_LABELS;
type Frequency = keyof typeof FREQUENCY_LABELS;

interface Cost { id: string; name: string; category: Category; amountCents: number; frequency: Frequency; monthlyCents: number }
interface Wage { staffId: string; name: string; avatar: string | null; minutes: number; bonusesCents: number; totalCents: number; missingRate: boolean }
interface Summary {
  costs: Cost[];
  wages: Wage[];
  fixedCents: number;
  wagesCents: number;
  totalCents: number;
  openDays: number;
  openMinutes: number;
  perDayCents: number | null;
  perHourCents: number | null;
}

const SUMMARY_QUERY = gql`
  query OperatingSummary($month: String!) {
    operatingSummary(month: $month) {
      month
      costs { id name category amountCents frequency monthlyCents }
      wages { staffId name avatar minutes bonusesCents totalCents missingRate }
      fixedCents wagesCents totalCents openDays openMinutes perDayCents perHourCents
    }
  }
`;
const SAVE_COST = gql`mutation SaveOperatingCost($id: ID, $input: OperatingCostInput!) { saveOperatingCost(id: $id, input: $input) }`;
const DELETE_COST = gql`mutation DeleteOperatingCost($id: ID!) { deleteOperatingCost(id: $id) }`;

// ---------- Mes (calendario de la tienda, "YYYY-MM") ----------
const currentMonth = useStoreTime().toStoreInput(new Date()).slice(0, 7);
const month = ref(currentMonth);
function shiftMonth(n: number) {
  const [y, m] = month.value.split("-").map(Number);
  month.value = new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
const monthLabel = computed(() => {
  const label = new Date(`${month.value}-15T12:00:00Z`).toLocaleDateString("es-ES", { timeZone: "UTC", month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
});

const { result, loading, error, refetch } = useQuery<{ operatingSummary: Summary }>(SUMMARY_QUERY, () => ({ month: month.value }), { fetchPolicy: "network-only" });
// Mientras llega otro mes se queda el anterior, atenuado: sin saltos.
const s = ref<Summary | null>(null);
watch(result, (r) => { if (r?.operatingSummary) s.value = r.operatingSummary; }, { immediate: true });

const missingRates = computed(() => s.value?.wages.filter((w) => w.missingRate).length ?? 0);

function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
function formatHours(min: number) {
  const m = min % 60;
  return `${Math.floor(min / 60)} h${m ? ` ${m}` : ""}`;
}

// ---------- Crear, editar y borrar ----------
const emptyForm = () => ({ id: "", name: "", amount: "" as string | number, frequency: "MES" as Frequency, category: "ALQUILER" as Category });
const form = reactive(emptyForm());
const editorOpen = ref(false);
const saving = ref(false);
const formError = ref("");
const confirmingDelete = ref(false);
const initial = ref("");
const dirty = computed(() => JSON.stringify(form) !== initial.value);
const { mutate: saveCost } = useMutation(SAVE_COST);
const { mutate: deleteCost } = useMutation(DELETE_COST);

function openEditor(c?: Cost) {
  Object.assign(form, emptyForm(), c ? { id: c.id, name: c.name, amount: c.amountCents, frequency: c.frequency, category: c.category } : {});
  initial.value = JSON.stringify(form);
  formError.value = "";
  confirmingDelete.value = false;
  editorOpen.value = true;
}
async function submit(action: () => Promise<unknown>, fallback: string) {
  saving.value = true;
  formError.value = "";
  try {
    await action();
    await refetch();
    editorOpen.value = false;
  } catch (err: any) {
    formError.value = err?.message ?? fallback;
  } finally {
    saving.value = false;
  }
}
const save = () =>
  submit(
    () => saveCost({ id: form.id || null, input: { name: form.name.trim(), category: form.category, amountCents: Number(form.amount), frequency: form.frequency } }),
    "No se pudo guardar el gasto"
  );
const remove = () => submit(() => deleteCost({ id: form.id }), "No se pudo borrar el gasto");
</script>

<style scoped>
.operating { display: flex; flex-direction: column; gap: 14px; container-type: inline-size; }
.error { margin: 0; color: var(--danger); }
.note { margin: 0; font-size: 13px; }
.stale { opacity: 0.55; }
.period { display: flex; align-items: center; gap: 8px; }
.period-label { min-width: 150px; text-align: center; }
.nav { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border: 1px solid var(--border-strong); border-radius: 8px; background: transparent; color: var(--text); cursor: pointer; }
.nav:hover { border-color: var(--accent); color: var(--accent); }
.link-button { border: none; background: none; padding: 6px 8px; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer; }

.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.tile { display: flex; flex-direction: column; gap: 2px; margin: 0; }
.tile.main { grid-column: 1 / -1; }
.tile strong { font-size: 22px; }
.tile.main strong { font-size: 28px; color: var(--accent); }
.tile .muted { font-size: 13px; }
.columns { display: grid; gap: 14px; align-items: start; }
@container (min-width: 760px) {
  .tiles { grid-template-columns: 1.4fr 1fr 1fr; }
  .tile.main { grid-column: auto; }
  .columns { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.block { display: flex; flex-direction: column; gap: 10px; margin: 0; min-width: 0; }
.block h2 { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin: 0; font-size: 18px; }
.rows { list-style: none; margin: 0; padding: 0; }
.rows > li { border-top: 1px solid var(--border); }
.row { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px 0; }
button.row { border: none; background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
button.row:hover { color: var(--accent); }
.row:focus-visible, .nav:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.row > svg { flex-shrink: 0; }
.row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
.row-text .muted, .warn { font-size: 13px; }
.warn { color: var(--color5); }

.cost-form { display: flex; flex-direction: column; gap: 12px; padding-bottom: 18px; }
.cost-form input, .cost-form select { width: 100%; min-width: 0; }
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.confirm-text { margin-right: auto; }
.delete-icon { margin-left: auto; }
</style>
