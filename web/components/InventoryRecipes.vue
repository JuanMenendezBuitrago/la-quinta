<template>
  <div class="recipes-view">
    <p class="muted intro">
      La receta dice qué insumos gasta <strong>una unidad</strong> de cada producto. Al entregar un
      pedido se descuentan solos. Marca «solo para llevar»
      (<CupSoda class="inline-icon" :size="15" :stroke-width="1.8" aria-hidden="true" />) en vasos, tapas y similares: se
      descuentan en los pedidos web y en los «para llevar», no en los de mesa. Qué insumo es cada
      opción de leche se indica al final de la página.
    </p>

    <div class="toolbar">
      <input v-model="search" class="search" type="search" autocomplete="off" placeholder="Buscar producto" aria-label="Buscar producto" />
      <label class="icon-toggle only-missing" :title="`Solo productos sin receta (${missingCount})`">
        <input v-model="onlyMissing" type="checkbox" class="visually-hidden" :aria-label="`Solo productos sin receta (${missingCount})`" />
        <ClipboardX :size="20" :stroke-width="1.8" aria-hidden="true" />
        <span v-if="missingCount" class="toggle-count" aria-hidden="true">{{ missingCount }}</span>
      </label>
    </div>

    <p v-if="!supplies.length && !loading" class="muted">Primero da de alta los insumos en «Stock».</p>
    <p v-if="loading && !categories.length" class="muted">Cargando la carta…</p>
    <EmptyState v-else-if="categories.length && onlyMissing && !missingCount" :icon="ClipboardCheck" title="No hay ningún producto sin receta" />
    <EmptyState v-else-if="categories.length && !groups.length" :icon="SearchX" title="Ningún producto coincide" />

    <InventoryPreparations v-if="supplies.length" :supplies="supplies" />

    <!-- Cada grupo empieza plegado -->
    <CollapsibleGroup
      v-for="group in groups"
      :key="group.id"
      :title="group.name"
      :open="isOpen(group.id)"
      @update:open="toggleGroup(group.id)"
    >
      <template #meta>
        {{ group.items.length }}
        <span v-if="group.missing" class="group-missing">· {{ group.missing }} sin receta</span>
      </template>
      <ul class="product-list">
        <li v-for="item in group.items" :key="item.id" class="product-row">
          <!-- Toda la fila abre el editor (crear o editar la receta), en un modal -->
          <button
            class="product-head"
            type="button"
            aria-haspopup="dialog"
            :title="recipeFor(item.id) ? 'Editar receta' : 'Crear receta'"
            @click="startEdit(item.id)"
          >
            <span class="product-info">
              <span class="product-name">
                {{ item.name }}
                <span v-if="!item.available" class="muted">(no disponible)</span>
              </span>
              <span v-if="item.isCombo" class="missing">Combo: esta receta se suma a la de sus productos</span>
              <span v-if="recipeFor(item.id)" class="muted summary">{{ summary(recipeFor(item.id)!) }}</span>
              <span v-else class="missing">Sin receta</span>
              <span v-if="recipeFor(item.id) && howToSummary(recipeFor(item.id)!)" class="muted how-summary">
                <ListOrdered :size="13" :stroke-width="2" aria-hidden="true" class="inline-icon" />
                {{ howToSummary(recipeFor(item.id)!) }}
              </span>
            </span>
            <template v-if="recipeFor(item.id)">
              <FoodCostChip
                v-if="(serverCost(item.id)?.costCents ?? 0) > 0"
                :pct="foodCostPct(serverCost(item.id)!.costCents, item.priceCents)"
                :incomplete="serverCost(item.id)!.missing.length > 0"
                class="head-cost"
                :class="{ incomplete: serverCost(item.id)!.missing.length }"
              />
              <FoodCostChip v-else :pct="null" class="head-cost" />
            </template>
          </button>
        </li>
      </ul>
    </CollapsibleGroup>

    <!-- Receta de un producto -->
    <EditorDialog
      :open="editorOpen"
      :title="editItem?.name ?? ''"
      :subtitle="editItem && !recipeFor(editItem.id) ? 'Nueva receta' : 'Lo que gasta una unidad'"
      :busy="saving"
      :dirty="dirty"
      @close="editorOpen = false"
    >
      <form v-if="editItem" class="editor" @submit.prevent="save(editItem.id)">
        <p v-if="!draft.length" class="muted">Sin ingredientes. Añade el primero.</p>
        <div v-for="(line, index) in draft" :key="line.key" class="line">
          <!-- "Solo para llevar", a la izquierda del insumo. Interruptor con icono: el checkbox sigue ahi (oculto) para teclado y lectores de pantalla -->
          <label class="icon-toggle" title="Solo para llevar">
            <input v-model="line.onlyTakeaway" type="checkbox" class="visually-hidden" aria-label="Solo para llevar" />
            <CupSoda :size="20" :stroke-width="1.8" aria-hidden="true" />
          </label>
          <select v-model="line.supplyId" aria-label="Insumo">
            <option value="" disabled>Insumo…</option>
            <option v-for="s in selectableSupplies(line.supplyId)" :key="s.id" :value="s.id">{{ s.name }}</option>
          </select>
          <QtyInput
            v-if="supplyById(line.supplyId)"
            :key="line.supplyId"
            v-model="line.qty"
            :unit="supplyById(line.supplyId)!.unit"
            class="line-qty"
            aria-label="Cantidad por unidad"
          />
          <span v-else class="line-qty" />
          <span class="line-cost muted">{{ lineCostText(line) }}</span>
          <button class="remove" type="button" :aria-label="`Quitar ingrediente ${index + 1}`" @click="draft.splice(index, 1)">×</button>
        </div>
        <button class="button secondary small add-line" type="button" @click="addLine">+ Ingrediente</button>

        <RecipeSteps v-model:steps="draftSteps" v-model:estimated-minutes="draftMinutes" />

        <!-- Coste con lo que hay en el editor (sin guardar): se ve al cambiar una cantidad. Las
             personalizaciones (lo que añade o cambia cada opcion) salen de la receta guardada. -->
        <p v-if="draftCost.cents > 0 || draftCost.missing.length || optionExtra(editItem.id).max" class="cost-summary">
          <FoodCostChip :pct="foodCostPct(draftCost.cents + optionExtra(editItem.id).max, editItem.priceCents)" :incomplete="draftCost.missing.length > 0" />
          <span>
            <template v-if="optionExtra(editItem.id).max || optionExtra(editItem.id).min">
              Receta {{ formatCop(draftCost.cents) }} + personalizaciones
              {{ optionExtra(editItem.id).min === optionExtra(editItem.id).max ? formatCop(optionExtra(editItem.id).max) : `${formatCop(optionExtra(editItem.id).min)} a ${formatCop(optionExtra(editItem.id).max)}` }}
              =
            </template>
            Coste <strong>{{ formatCop(draftCost.cents + optionExtra(editItem.id).max) }}</strong>
            <template v-if="editItem.priceCents > 0"> de {{ formatCop(editItem.priceCents) }} · margen {{ formatCop(editItem.priceCents - draftCost.cents - optionExtra(editItem.id).max) }}</template>
            <template v-if="draftCost.takeawayCents > 0"> · para llevar +{{ formatCop(draftCost.takeawayCents) }}</template>
          </span>
        </p>
        <p v-if="optionExtra(editItem.id).max || optionExtra(editItem.id).min" class="muted cost-missing">
          Las personalizaciones cuentan con la opción que más cuesta (descontando su suplemento). Lo variable
          (mantequilla o queso, mermelada o miel) va en cada opción, en «Opciones de la carta», al final.
        </p>
        <p v-if="draftCost.missing.length" class="muted cost-missing">
          Sin precio (el coste se queda corto): {{ draftCost.missing.join(", ") }}. Ponlo en «Stock» → Editar.
        </p>

        <p v-if="error" class="error">{{ error }}</p>
        <div class="actions">
          <button class="button" type="submit" :disabled="saving || !canSave">{{ saving ? "Guardando…" : "Guardar" }}</button>
          <button v-if="recipeFor(editItem.id)" class="button secondary danger push" type="button" :disabled="saving" @click="save(editItem.id, true)">
            Quitar receta
          </button>
        </div>
      </form>
    </EditorDialog>

    <InventoryOptionSupplies :supplies="supplies" />
  </div>
</template>

<script setup lang="ts">
import EditorDialog from "~/components/EditorDialog.vue";
import EmptyState from "~/components/EmptyState.vue";
import { ClipboardCheck, ClipboardX, CupSoda, ListOrdered, SearchX } from "lucide-vue-next";
import {
  foodCostPct,
  formatCop,
  PRODUCT_COSTS_QUERY,
  type ProductCost,
  formatQty,
  editableSteps,
  howToSummary,
  RECIPE_MENU_QUERY,
  RECIPES_QUERY,
  SET_RECIPE,
  SUPPLIES_QUERY,
  type Recipe,
  type RecipeStep,
  type Supply,
} from "~/composables/useInventory";
import QtyInput from "~/components/QtyInput.vue";
import FoodCostChip from "~/components/FoodCostChip.vue";
import CollapsibleGroup from "~/components/CollapsibleGroup.vue";
import InventoryOptionSupplies from "~/components/InventoryOptionSupplies.vue";
import InventoryPreparations from "~/components/InventoryPreparations.vue";
import RecipeSteps from "~/components/RecipeSteps.vue";
import { fuzzyScore } from "~/composables/useFuzzySearch";

interface RecipeMenuCategory {
  id: string;
  name: string;
  items: { id: string; name: string; available: boolean; priceCents: number; isCombo: boolean }[];
}

const { result: menuResult, loading } = useQuery<{ menu: RecipeMenuCategory[] }>(RECIPE_MENU_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const { result: recipesResult, refetch: refetchRecipes } = useQuery<{ recipes: Recipe[] }>(RECIPES_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const { result: suppliesResult } = useQuery<{ supplies: Supply[] }>(SUPPLIES_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));

// Los combos no tienen receta: al servirlos se descuenta la de cada producto que llevan (lo que
// lleven se cambia en Carta). Solo sale el que ya tenga una propia, con aviso, para poder vaciarla:
// se descontaria ademas de la de sus partes.
const categories = computed(() =>
  (menuResult.value?.menu ?? []).map((c) => ({ ...c, items: c.items.filter((i) => !i.isCombo || recipeFor(i.id)) }))
);
const recipes = computed(() => recipesResult.value?.recipes ?? []);
const supplies = computed(() => suppliesResult.value?.supplies ?? []);

function recipeFor(menuItemId: string) {
  return recipes.value.find((r) => r.menuItemId === menuItemId) ?? null;
}
/** Sin ingredientes no descuenta nada: cuenta como «sin receta» aunque tenga pasos. */
function hasIngredients(menuItemId: string) {
  return !!recipeFor(menuItemId)?.lines.length;
}
function supplyById(id: string) {
  return supplies.value.find((s) => s.id === id) ?? null;
}
function summary(recipe: Recipe) {
  if (!recipe.lines.length) return "Sin ingredientes";
  return recipe.lines
    .map((l) => `${formatQty(l.qty, l.supply.unit)} ${l.supply.name}${l.onlyTakeaway ? " (llevar)" : ""}`)
    .join(" · ");
}

// --- Coste (precio de referencia de cada insumo; en una elaboracion, el de sus ingredientes) ---
interface CostLine {
  supplyId: string;
  qty: number | null;
  onlyTakeaway: boolean;
}
function costOf(lines: CostLine[]) {
  let cents = 0;
  let takeawayCents = 0;
  const missing: string[] = [];
  for (const line of lines) {
    const supply = supplyById(line.supplyId);
    if (!supply || line.qty == null) continue;
    if (supply.unitCostCents == null) {
      if (!missing.includes(supply.name)) missing.push(supply.name);
      continue;
    }
    if (line.onlyTakeaway) takeawayCents += supply.unitCostCents * line.qty;
    else cents += supply.unitCostCents * line.qty;
  }
  return { cents, takeawayCents, missing };
}
// Coste calculado en el servidor (con las personalizaciones), de la receta guardada.
const { result: costsResult, refetch: refetchCosts } = useQuery<{ productCosts: ProductCost[] }>(PRODUCT_COSTS_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
function serverCost(menuItemId: string) {
  return costsResult.value?.productCosts.find((c) => c.menuItemId === menuItemId) ?? null;
}
/** Lo que suman las personalizaciones a la receta: con la opcion mas cara (max) y la mas barata (min). */
function optionExtra(menuItemId: string) {
  const c = serverCost(menuItemId);
  if (!c || c.recipeCents == null || c.costCents == null) return { min: 0, max: 0 };
  return { min: (c.costMinCents ?? c.costCents) - c.recipeCents, max: c.costCents - c.recipeCents };
}
function lineCostText(line: CostLine) {
  const supply = supplyById(line.supplyId);
  if (!supply || line.qty == null) return "";
  if (supply.unitCostCents == null) return "sin precio";
  return formatCop(supply.unitCostCents * line.qty);
}

const search = ref("");
const onlyMissing = ref(false);
const missingCount = computed(
  () => categories.value.flatMap((c) => c.items).filter((i) => !hasIngredients(i.id)).length
);

// Sin tildes, palabras en cualquier orden y con alguna errata (ver useFuzzySearch).
const groups = computed(() => {
  const q = search.value.trim();
  return categories.value
    .map((c) => ({
      ...c,
      items: c.items.filter(
        (i) => (!q || fuzzyScore(q, i.name) !== null) && (!onlyMissing.value || !hasIngredients(i.id))
      ),
    }))
    .filter((c) => c.items.length)
    .map((c) => ({ ...c, missing: c.items.filter((i) => !hasIngredients(i.id)).length }));
});

// Grupos desplegados (por defecto, ninguno).
const openGroups = ref(new Set<string>());
function isOpen(id: string) {
  return openGroups.value.has(id);
}
function toggleGroup(id: string) {
  const next = new Set(openGroups.value);
  if (!next.delete(id)) next.add(id);
  openGroups.value = next;
}
// Al buscar o filtrar "sin receta" se despliegan los grupos con resultados: si no, no se verian.
watch(
  () => [search.value.trim(), onlyMissing.value] as const,
  ([q, missing]) => {
    if (q || missing) openGroups.value = new Set([...openGroups.value, ...groups.value.map((g) => g.id)]);
  }
);

// --- Editor (una receta a la vez) ---
interface DraftLine {
  key: number;
  supplyId: string;
  qty: number | null;
  onlyTakeaway: boolean;
}
let nextKey = 0;
const editingId = ref("");
const editorOpen = ref(false);
// Si al guardar deja de estar en la lista, se sigue viendo hasta que el modal acaba de cerrarse
const editItem = computed<RecipeMenuCategory["items"][number] | null>(
  (old) => categories.value.flatMap((c) => c.items).find((i) => i.id === editingId.value) ?? (old?.id === editingId.value ? old : null)
);
const draft = ref<DraftLine[]>([]);
const draftSteps = ref<RecipeStep[]>([]);
const draftMinutes = ref<number | null>(null);
const saving = ref(false);
const error = ref("");

// Solo insumos activos; el que ya tuviera la linea se mantiene en la lista aunque se desactive.
function selectableSupplies(current: string) {
  return supplies.value.filter((s) => s.active || s.id === current);
}

function startEdit(menuItemId: string) {
  editingId.value = menuItemId;
  error.value = "";
  draft.value = (recipeFor(menuItemId)?.lines ?? []).map((l) => ({
    key: nextKey++,
    supplyId: l.supply.id,
    qty: l.qty,
    onlyTakeaway: l.onlyTakeaway,
  }));
  draftSteps.value = editableSteps(recipeFor(menuItemId)?.steps);
  draftMinutes.value = recipeFor(menuItemId)?.estimatedMinutes ?? null;
  if (!draft.value.length) addLine();
  initialDraft.value = draftKey();
  editorOpen.value = true;
}
// Lo que habia al abrir, para saber si hay cambios sin guardar
const draftKey = () => JSON.stringify([draft.value, draftSteps.value, draftMinutes.value]);
const initialDraft = ref("");
const dirty = computed(() => draftKey() !== initialDraft.value);
function addLine() {
  draft.value.push({ key: nextKey++, supplyId: "", qty: null, onlyTakeaway: false });
}

const draftCost = computed(() => costOf(draft.value));

// Una fila sin tocar (sin insumo ni cantidad) no cuenta: una receta puede tener solo pasos.
const isBlank = (l: DraftLine) => !l.supplyId && l.qty === null;
const canSave = computed(() => draft.value.every((l) => isBlank(l) || (l.supplyId && l.qty !== null && l.qty > 0)));

const { mutate: setRecipe } = useMutation(SET_RECIPE);

async function save(menuItemId: string, removeRecipe = false) {
  saving.value = true;
  error.value = "";
  try {
    const lines = removeRecipe
      ? []
      : draft.value.filter((l) => !isBlank(l)).map((l) => ({ supplyId: l.supplyId, qty: l.qty, onlyTakeaway: l.onlyTakeaway }));
    await setRecipe({
      menuItemId,
      lines,
      steps: removeRecipe ? [] : draftSteps.value,
      estimatedMinutes: removeRecipe ? null : draftMinutes.value,
    });
    await Promise.all([refetchRecipes(), refetchCosts()]);
    editorOpen.value = false;
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo guardar la receta";
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.recipes-view { container-type: inline-size; }
.intro { font-size: 14px; margin: 0 0 14px; }
.toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 14px; flex-wrap: wrap; }
.search {
  flex: 1 1 200px;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}

.group-missing { color: var(--danger); }
.product-list { list-style: none; padding: 0; margin: 0; }
.product-row { position: relative; border-bottom: 1px solid var(--border); }
.product-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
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
.product-head:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.product-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.product-head:disabled { cursor: default; }
.product-row .editor { padding: 0 8px 12px; }
.product-info { display: flex; flex-direction: column; min-width: 0; }
.product-name { font-weight: 600; overflow-wrap: anywhere; }
.summary { font-size: 13.5px; overflow-wrap: anywhere; }
.how-summary { font-size: 13px; }
.missing { font-size: 13px; color: var(--danger); }
.button.small { padding: 6px 10px; font-size: 13px; min-height: 36px; flex-shrink: 0; }

.editor { display: flex; flex-direction: column; gap: 10px; margin-top: 10px; }
.line {
  display: grid;
  grid-template-columns: auto minmax(0, 1.4fr) minmax(0, 1fr) 72px auto;
  gap: 8px;
  align-items: center;
}
/* Movil: vaso + insumo en una fila; cantidad y quitar debajo */
@media (max-width: 560px) {
  .line { grid-template-columns: auto minmax(0, 1fr) auto; }
  .line select { grid-column: 2 / -1; }
  .line .line-qty { grid-column: 1 / 3; }
  .line .line-cost { grid-column: 1 / -1; order: 5; text-align: left; padding-left: 44px; margin-top: -4px; }
}
.line-cost { font-size: 13px; text-align: right; white-space: nowrap; }
.head-cost { margin-left: auto; }
.head-cost.incomplete { opacity: 0.7; }
.cost-summary { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 4px 0 0; font-size: 14.5px; }
.cost-missing { margin: 0; font-size: 13px; }
.line select {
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
/* Interruptores con icono ("solo para llevar", "solo sin receta"): encendidos, en color de acento */
.icon-toggle {
  position: relative;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border);
  color: var(--text-muted);
  cursor: pointer;
  transition: background-color 0.2s ease, color 0.2s ease, border-color 0.2s ease;
}
.icon-toggle:hover { color: var(--text); }
.icon-toggle:has(input:checked) { background: var(--accent-strong); border-color: var(--accent-strong); color: var(--bg); }
.icon-toggle:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.only-missing { width: 42px; height: 42px; }
.toggle-count {
  position: absolute;
  top: -6px;
  right: -8px;
  min-width: 20px;
  padding: 1px 5px;
  border-radius: 999px;
  background: var(--danger);
  color: var(--on-danger);
  font-size: 11px;
  font-weight: 700;
  line-height: 16px;
  text-align: center;
}
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.inline-icon { vertical-align: -2px; }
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
.add-line { align-self: flex-start; }
.error { color: var(--danger); margin: 0; }
/* Siempre a la vista, aunque la receta sea larga */
.actions { position: sticky; bottom: 0; z-index: 1; display: flex; gap: 8px; flex-wrap: wrap; padding: 10px 0 16px; background: var(--surface); }
.actions .push { margin-left: auto; }
.danger { color: var(--danger); border-color: var(--danger); }
/* Tablet (y pantallas anchas): cada receta en su tarjeta, en tres columnas (dos en vertical). */
@container (min-width: 640px) {
  .product-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 12px 0; }
  .product-row { display: flex; flex-direction: column; min-width: 0; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; }
    .product-head { flex: 1 1 auto; padding: 12px 14px; border-radius: 11px; }
  .product-row .summary { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; }
  /* El coste, al pie de la tarjeta */
  .product-head { flex-direction: column; align-items: flex-start; gap: 8px; }
  .product-info { gap: 2px; }
  .head-cost { margin: auto 0 0; }
}
@container (min-width: 900px) {
  .product-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
