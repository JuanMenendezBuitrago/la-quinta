<template>
  <!-- Elaboraciones (guacamole, almibar...): insumos con su propia receta por tanda. Plegado por defecto -->
  <CollapsibleGroup title="Elaboraciones" :open="open" @update:open="open = $event">
    <template #meta>{{ preparations.length }}</template>
    <p class="muted intro">
      Insumos que se preparan aquí (guacamole, almíbar…). Se indica lo que gasta <strong>una tanda</strong>
      y cuánto sale. Al registrar «Producir» en Stock se restan los ingredientes y se suma lo producido;
      en las recetas de la carta se usan como cualquier otro insumo.
    </p>

    <ul class="prep-list">
      <li v-for="row in rows" :key="row.supply.id" class="prep-row" :class="{ editing: editingId === row.supply.id }">
        <button
          class="prep-head"
          type="button"
          :disabled="saving && editingId === row.supply.id"
          :aria-expanded="editingId === row.supply.id"
          :title="editingId === row.supply.id ? 'Cerrar sin guardar' : 'Editar elaboración'"
          @click="editingId === row.supply.id ? close() : startEdit(row.supply.id)"
        >
          <span class="prep-name">{{ row.supply.name }}</span>
          <span v-if="row.prep" class="muted summary">{{ summary(row.prep) }}</span>
          <span v-else class="muted summary">Nueva elaboración</span>
          <span v-if="row.prep && howToSummary(row.prep)" class="muted how-summary">
            <ListOrdered :size="13" :stroke-width="2" aria-hidden="true" class="inline-icon" />
            {{ howToSummary(row.prep) }}
          </span>
        </button>
        <button v-if="editingId === row.supply.id" class="close-editor" type="button" aria-label="Cerrar sin guardar" title="Cerrar sin guardar" :disabled="saving" @click="close">
          <X :size="22" :stroke-width="2" aria-hidden="true" />
        </button>

        <form v-if="editingId === row.supply.id" class="editor" @submit.prevent="save(row.supply.id)">
          <div class="yield">
            <span class="muted">Una tanda da</span>
            <QtyInput v-model="yieldQty" :unit="row.supply.unit" large-unit class="line-qty" aria-label="Lo que sale de una tanda" />
          </div>
          <div v-for="(line, index) in draft" :key="line.key" class="line">
            <select v-model="line.supplyId" aria-label="Ingrediente">
              <option value="" disabled>Ingrediente…</option>
              <option v-for="s in ingredientOptions(row.supply.id, line.supplyId)" :key="s.id" :value="s.id">{{ s.name }}</option>
            </select>
            <QtyInput
              v-if="supplyById(line.supplyId)"
              :key="line.supplyId"
              v-model="line.qty"
              :unit="supplyById(line.supplyId)!.unit"
              large-unit
              class="line-qty"
              aria-label="Cantidad por tanda"
            />
            <span v-else class="line-qty" />
            <button class="remove" type="button" :aria-label="`Quitar ingrediente ${index + 1}`" @click="draft.splice(index, 1)">×</button>
          </div>
          <button class="button secondary small add-line" type="button" @click="addLine">+ Ingrediente</button>

          <RecipeSteps v-model:steps="draftSteps" v-model:estimated-minutes="draftMinutes" per="de una tanda" />

          <p v-if="error" class="error">{{ error }}</p>
          <div class="actions">
            <button class="button" type="submit" :disabled="saving || !canSave">{{ saving ? "Guardando…" : "Guardar" }}</button>
            <button v-if="row.prep" class="button secondary danger push" type="button" :disabled="saving" @click="save(row.supply.id, true)">
              Quitar elaboración
            </button>
          </div>
        </form>
      </li>
    </ul>

    <!-- Convertir un insumo existente en elaboracion -->
    <select v-if="candidates.length" class="new-prep" :value="''" aria-label="Nueva elaboración" @change="startNew(($event.target as HTMLSelectElement).value)">
      <option value="" disabled>+ Nueva elaboración (elige el insumo)…</option>
      <option v-for="s in candidates" :key="s.id" :value="s.id">{{ s.name }}</option>
    </select>
  </CollapsibleGroup>
</template>

<script setup lang="ts">
import { ListOrdered, X } from "lucide-vue-next";
import {
  editableSteps,
  formatQty,
  howToSummary,
  PREPARATIONS_QUERY,
  SET_PREPARATION,
  type Preparation,
  type RecipeStep,
  type Supply,
} from "~/composables/useInventory";
import QtyInput from "~/components/QtyInput.vue";
import CollapsibleGroup from "~/components/CollapsibleGroup.vue";
import RecipeSteps from "~/components/RecipeSteps.vue";

const props = defineProps<{ supplies: Supply[] }>();

const { result, refetch } = useQuery<{ preparations: Preparation[] }>(PREPARATIONS_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const preparations = computed(() =>
  [...(result.value?.preparations ?? [])].sort((a, b) => a.supply.name.localeCompare(b.supply.name, "es"))
);

const open = ref(false);
// Insumo que se esta convirtiendo en elaboracion (aun sin receta guardada): sale arriba de la lista.
const newId = ref("");

function supplyById(id: string) {
  return props.supplies.find((s) => s.id === id) ?? null;
}
function prepFor(id: string) {
  return preparations.value.find((p) => p.supply.id === id) ?? null;
}

const rows = computed(() => {
  const list: { supply: Supply; prep: Preparation | null }[] = preparations.value.map((p) => ({ supply: p.supply, prep: p }));
  const pending = newId.value && !prepFor(newId.value) ? supplyById(newId.value) : null;
  return pending ? [{ supply: pending, prep: null }, ...list] : list;
});

const candidates = computed(() => props.supplies.filter((s) => s.active && !prepFor(s.id) && s.id !== newId.value));

function summary(prep: Preparation) {
  const parts = prep.lines.map((l) => `${formatQty(l.qty, l.supply.unit)} ${l.supply.name}`).join(" · ");
  return `Tanda de ${formatQty(prep.yieldQty, prep.supply.unit)}: ${parts}`;
}

// Ingredientes posibles: activos (o el que ya tuviera la linea), sin la propia elaboracion.
// Los ciclos (A lleva B y B lleva A) los rechaza la API con un mensaje claro.
function ingredientOptions(madeId: string, current: string) {
  return props.supplies.filter((s) => s.id !== madeId && (s.active || s.id === current));
}

// --- Editor (una elaboracion a la vez) ---
interface DraftLine {
  key: number;
  supplyId: string;
  qty: number | null;
}
let nextKey = 0;
const editingId = ref("");
const yieldQty = ref<number | null>(null);
const draft = ref<DraftLine[]>([]);
const draftSteps = ref<RecipeStep[]>([]);
const draftMinutes = ref<number | null>(null);
const saving = ref(false);
const error = ref("");

function startEdit(supplyId: string) {
  const prep = prepFor(supplyId);
  editingId.value = supplyId;
  error.value = "";
  yieldQty.value = prep?.yieldQty ?? null;
  draft.value = (prep?.lines ?? []).map((l) => ({ key: nextKey++, supplyId: l.supply.id, qty: l.qty }));
  draftSteps.value = editableSteps(prep?.steps);
  draftMinutes.value = prep?.estimatedMinutes ?? null;
  if (!draft.value.length) addLine();
}
// «Editar receta» desde Stock: abre esta elaboracion (en cuanto esten cargadas) y la muestra.
const requested = useState("lq-edit-preparation", () => "");
watch(
  [requested, preparations],
  async ([id]) => {
    if (!id || !prepFor(id)) return;
    requested.value = "";
    open.value = true;
    startEdit(id);
    await nextTick();
    document.querySelector(".prep-row.editing")?.scrollIntoView({ behavior: "smooth", block: "center" });
  },
  { immediate: true }
);

function startNew(supplyId: string) {
  if (!supplyId) return;
  newId.value = supplyId;
  startEdit(supplyId);
}
function close() {
  editingId.value = "";
  newId.value = "";
}
function addLine() {
  draft.value.push({ key: nextKey++, supplyId: "", qty: null });
}

const canSave = computed(
  () => yieldQty.value !== null && yieldQty.value > 0 && draft.value.length > 0 && draft.value.every((l) => l.supplyId && l.qty !== null && l.qty > 0)
);

const { mutate: setPreparation } = useMutation(SET_PREPARATION);

async function save(supplyId: string, remove = false) {
  saving.value = true;
  error.value = "";
  try {
    await setPreparation({
      supplyId,
      yieldQty: remove ? 1 : yieldQty.value,
      lines: remove ? [] : draft.value.map((l) => ({ supplyId: l.supplyId, qty: l.qty })),
      steps: remove ? [] : draftSteps.value,
      estimatedMinutes: remove ? null : draftMinutes.value,
    });
    await refetch();
    close();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo guardar la elaboración";
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.intro { font-size: 14px; margin: 10px 0; }
.prep-list { list-style: none; padding: 0; margin: 0; }
.prep-row { position: relative; border-bottom: 1px solid var(--border); }
.prep-row.editing .prep-head { padding-right: 52px; }
.prep-head {
  width: 100%;
  display: flex;
  flex-direction: column;
  padding: 10px 8px;
  border: none;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.prep-head:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.prep-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.prep-head:disabled { cursor: default; }
.prep-name { font-weight: 600; overflow-wrap: anywhere; }
.summary { font-size: 13.5px; overflow-wrap: anywhere; }
.how-summary { font-size: 13px; }
.inline-icon { vertical-align: -2px; }
.close-editor {
  position: absolute;
  top: 4px;
  right: 2px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.close-editor:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.close-editor:disabled { opacity: 0.45; cursor: not-allowed; }

.editor { display: flex; flex-direction: column; gap: 10px; padding: 0 8px 12px; }
.yield { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.line {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  gap: 8px;
  align-items: center;
}
@media (max-width: 560px) {
  .line { grid-template-columns: minmax(0, 1fr) auto; }
  .line select { grid-column: 1 / -1; }
}
.line select, .new-prep {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
  background: var(--bg);
  color: inherit;
}
.new-prep { margin: 10px 0 14px; }
.remove {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  font-size: 18px;
  cursor: pointer;
}
.button.small { padding: 6px 10px; font-size: 13px; min-height: 36px; flex-shrink: 0; }
.add-line { align-self: flex-start; }
.error { color: var(--danger); margin: 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.actions .push { margin-left: auto; }
.danger { color: var(--danger); border-color: var(--danger); }
</style>
