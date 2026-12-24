<template>
  <!-- Elaboraciones (guacamole, almibar...): insumos con su propia receta por tanda. Plegado por defecto -->
  <div>
    <CollapsibleGroup title="Elaboraciones" :open="open" @update:open="open = $event">
      <template #meta>{{ preparations.length }}</template>
      <p class="muted intro">
        Insumos que se preparan aquí (guacamole, almíbar…). Se indica lo que gasta <strong>una tanda</strong>
        y cuánto sale. Al registrar «Producir» en Stock se restan los ingredientes y se suma lo producido;
        en las recetas de la carta se usan como cualquier otro insumo.
      </p>

      <ul class="prep-list">
        <li v-for="row in preparations" :key="row.supply.id" class="prep-row">
          <button
            class="prep-head"
            type="button"
            aria-haspopup="dialog"
            title="Editar elaboración"
            @click="startEdit(row.supply.id)"
          >
            <span class="prep-name">{{ row.supply.name }}</span>
            <span class="muted summary">{{ summary(row) }}</span>
            <span v-if="howToSummary(row)" class="muted how-summary">
              <ListOrdered :size="13" :stroke-width="2" aria-hidden="true" class="inline-icon" />
              {{ howToSummary(row) }}
            </span>
          </button>
        </li>
      </ul>

      <!-- Convertir un insumo existente en elaboracion -->
      <select v-if="candidates.length" class="new-prep" :value="''" aria-label="Nueva elaboración" @change="startNew($event)">
        <option value="" disabled>+ Nueva elaboración (elige el insumo)…</option>
        <option v-for="s in candidates" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select>
    </CollapsibleGroup>

    <!-- Receta por tanda de una elaboracion -->
    <EditorDialog
      :open="editorOpen"
      :title="editSupply?.name ?? ''"
      :subtitle="editSupply && !prepFor(editSupply.id) ? 'Nueva elaboración' : 'Lo que gasta una tanda'"
      :busy="saving"
      :dirty="dirty"
      @close="close"
    >
      <form v-if="editSupply" class="editor" @submit.prevent="save(editSupply.id)">
        <div class="yield">
          <span class="muted">Una tanda da</span>
          <QtyInput v-model="yieldQty" :unit="editSupply.unit" large-unit class="line-qty" aria-label="Lo que sale de una tanda" />
        </div>
        <div v-for="(line, index) in draft" :key="line.key" class="line">
          <select v-model="line.supplyId" aria-label="Ingrediente">
            <option value="" disabled>Ingrediente…</option>
            <option v-for="s in ingredientOptions(editSupply.id, line.supplyId)" :key="s.id" :value="s.id">{{ s.name }}</option>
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
          <button v-if="prepFor(editSupply.id)" class="button secondary danger push" type="button" :disabled="saving" @click="save(editSupply.id, true)">
            Quitar elaboración
          </button>
        </div>
      </form>
    </EditorDialog>
  </div>
</template>

<script setup lang="ts">
import EditorDialog from "~/components/EditorDialog.vue";
import { ListOrdered } from "lucide-vue-next";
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

function supplyById(id: string) {
  return props.supplies.find((s) => s.id === id) ?? null;
}
function prepFor(id: string) {
  return preparations.value.find((p) => p.supply.id === id) ?? null;
}

const candidates = computed(() => props.supplies.filter((s) => s.active && !prepFor(s.id)));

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
const editorOpen = ref(false);
/** Lo que se edita: una elaboracion, o un insumo que se esta convirtiendo en una (sin receta aun). */
const editSupply = computed(() => prepFor(editingId.value)?.supply ?? supplyById(editingId.value));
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
  initialDraft.value = draftKey();
  editorOpen.value = true;
}
// Lo que habia al abrir, para saber si hay cambios sin guardar
function draftKey() {
  return JSON.stringify([yieldQty.value, draft.value, draftSteps.value, draftMinutes.value]);
}
const initialDraft = ref("");
const dirty = computed(() => draftKey() !== initialDraft.value);

// «Editar receta» desde Stock: abre esta elaboracion (en cuanto esten cargadas) y la muestra.
const requested = useState("lq-edit-preparation", () => "");
watch(
  [requested, preparations],
  ([id]) => {
    if (!id || !prepFor(id)) return;
    requested.value = "";
    open.value = true;
    startEdit(id);
  },
  { immediate: true }
);

function startNew(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value) startEdit(select.value);
  select.value = "";
}
function close() {
  editorOpen.value = false;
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
/* Siempre a la vista, aunque la receta sea larga */
.actions { position: sticky; bottom: 0; z-index: 1; display: flex; gap: 8px; flex-wrap: wrap; padding: 10px 0 16px; background: var(--surface); }
.actions .push { margin-left: auto; }
.danger { color: var(--danger); border-color: var(--danger); }
/* Tablet (y pantallas anchas): cada receta en su tarjeta, en tres columnas (dos en vertical). */
@container (min-width: 640px) {
  .prep-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 12px 0; }
  .prep-row { display: flex; flex-direction: column; min-width: 0; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
    .prep-head { flex: 1 1 auto; padding: 12px 14px; border-radius: 11px; }
  .prep-row .summary { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
  .prep-head { gap: 2px; justify-content: flex-start; }
}
@container (min-width: 900px) {
  .prep-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
