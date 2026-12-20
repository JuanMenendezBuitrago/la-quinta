<template>
  <div class="stock-view">
    <div class="toolbar">
      <input v-model="search" class="search" type="search" autocomplete="off" placeholder="Buscar insumo" aria-label="Buscar insumo" />
      <label v-if="isGestion && noPriceCount" class="field-inline no-price-filter">
        <input v-model="onlyNoPrice" type="checkbox" role="switch" />
        <span>Sin precio ({{ noPriceCount }})</span>
      </label>
    </div>
    <!-- En la cabecera de la seccion, a la derecha (solo en cliente: Teleport fuera de #teleports no se renderiza en SSR) -->
    <ClientOnly>
      <Teleport v-if="isGestion" to="#staff-hero-actions">
        <button class="button" type="button" :disabled="creating" @click="startCreate">+ Nuevo insumo</button>
      </Teleport>
    </ClientOnly>

    <!-- Alta de insumo (gestion) -->
    <form v-if="creating" class="card supply-form" @submit.prevent="saveNew">
      <h3>Nuevo insumo</h3>
      <SupplyFields v-model="form" :categories="categories" />
      <label class="field">
        <span class="muted">Stock actual (opcional)</span>
        <QtyInput v-model="initialStock" :unit="form.unit" aria-label="Stock actual" />
      </label>
      <p v-if="formError" class="error">{{ formError }}</p>
      <div class="actions">
        <button class="button" type="submit" :disabled="saving">{{ saving ? "Guardando…" : "Crear" }}</button>
        <button class="button secondary cancel" type="button" @click="creating = false"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
      </div>
    </form>

    <p v-if="loading && !supplies.length" class="muted">Cargando inventario…</p>
    <EmptyState v-else-if="!supplies.length" :icon="Package" title="Todavía no hay insumos">
      {{ isGestion ? "Crea el primero con «+ Nuevo insumo»." : "Gestión debe darlos de alta." }}
    </EmptyState>
    <EmptyState v-else-if="!groups.length" :icon="SearchX" title="Ningún insumo coincide con la búsqueda" />

    <section v-for="group in groups" :key="group.title" class="group">
      <h3 :class="{ 'low-title': group.low }">{{ group.title }} ({{ group.items.length }})</h3>
      <ul class="supply-list">
        <li v-for="supply in group.items" :key="supply.id" class="supply-row" :class="{ low: supply.low && supply.active, inactive: !supply.active, open: openId === supply.id }">
          <div class="supply-main">
            <button type="button" class="supply-name" :aria-expanded="isOpen(supply, 'historial')" @click="toggle(supply, 'historial')">
              {{ supply.name }}
            </button>
            <span class="supply-qty">
              <strong>{{ formatQty(supply.stock, supply.unit) }}</strong>
              <span class="muted"> · mín. {{ formatQty(supply.minStock, supply.unit) }}</span>
              <template v-if="isGestion && supply.active">
                <span v-if="supply.unitCostCents != null" class="muted"> · {{ formatUnitCost(supply.unitCostCents, supply.unit) }}</span>
                <span v-else class="no-price"> · sin precio</span>
              </template>
            </span>
          </div>
          <div class="row-actions">
            <template v-if="supply.active">
              <button v-if="prepFor(supply.id)" type="button" class="button secondary small" @click="toggle(supply, 'producir')">Producir</button>
              <!-- Una elaboracion no se compra: se produce -->
              <button v-if="!prepFor(supply.id)" type="button" class="button secondary small" @click="toggle(supply, 'entrada')">Entrada</button>
              <button type="button" class="button secondary small" @click="toggle(supply, 'merma')">Merma</button>
              <button type="button" class="button secondary small" @click="toggle(supply, 'ajuste')">Ajuste</button>
            </template>
            <button v-if="isGestion" type="button" class="button secondary small" @click="toggle(supply, 'editar')">Editar</button>
          </div>

          <!-- Entrada / merma / ajuste -->
          <form v-if="openId === supply.id && ['entrada', 'merma', 'ajuste'].includes(mode)" class="panel" @submit.prevent="saveMovement(supply)">
            <label class="field">
              <span class="muted">{{ movementLabel }}</span>
              <QtyInput v-model="qty" :unit="supply.unit" :allow-negative="mode === 'ajuste'" :placeholder="mode === 'ajuste' ? 'Ej. -250 o 250' : '0'" :aria-label="movementLabel" />
            </label>
            <label class="field">
              <span class="muted">{{ mode === "entrada" ? "Nota (opcional: proveedor, factura…)" : "Motivo" }}</span>
              <input v-model="note" type="text" maxlength="200" :placeholder="mode === 'merma' ? 'Ej. leche cortada, vaso roto' : ''" />
            </label>
            <p v-if="panelError" class="error">{{ panelError }}</p>
            <div class="actions">
              <button class="button" type="submit" :disabled="saving || !canSaveMovement">{{ saving ? "Guardando…" : "Guardar" }}</button>
              <button class="button secondary cancel" type="button" @click="close"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
            </div>
          </form>

          <!-- Producir una elaboracion: resta los ingredientes en proporcion a la tanda -->
          <form v-else-if="openId === supply.id && mode === 'producir' && prepFor(supply.id)" class="panel" @submit.prevent="saveProduction(supply)">
            <div class="produce-row">
              <QtyInput :key="qtyKey" v-model="qty" :unit="supply.unit" large-unit aria-label="Cantidad producida" placeholder="Cantidad producida" />
              <button
                v-for="n in [1, 2]"
                :key="n"
                type="button"
                class="button secondary small"
                :title="`${n} tanda${n > 1 ? 's' : ''}: ${formatQty(prepFor(supply.id)!.yieldQty * n, supply.unit)}`"
                @click="setBatches(supply, n)"
              >
                ×{{ n }}
              </button>
            </div>
            <ul v-if="productionPreview.length" class="preview">
              <li v-for="p in productionPreview" :key="p.supply.id" :class="{ short: p.short }">
                −{{ formatQty(p.qty, p.supply.unit) }} {{ p.supply.name }}
                <span class="muted">(hay {{ formatQty(Math.max(p.supply.stock, 0), p.supply.unit) }})</span>
              </li>
            </ul>
            <input v-model="note" type="text" maxlength="200" placeholder="Nota (opcional)" aria-label="Nota" class="note-input" />
            <p v-if="panelError" class="error">{{ panelError }}</p>
            <div class="actions">
              <button class="button" type="submit" :disabled="saving || !qty || qty <= 0">{{ saving ? "Guardando…" : "Guardar" }}</button>
              <button class="button secondary cancel" type="button" @click="close"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
            </div>
          </form>

          <!-- Editar (gestion) -->
          <form v-else-if="openId === supply.id && mode === 'editar'" class="panel" @submit.prevent="saveEdit(supply)">
            <SupplyFields v-model="form" :categories="categories" :price-updated-at="supply.priceUpdatedAt" :hide-price="!!prepFor(supply.id)" />
            <!-- Elaboracion: no se compra, su coste sale de su receta por tanda -->
            <div v-if="prepCost(supply)" class="prep-cost">
              <p>
                <template v-if="prepCost(supply)!.unitCost != null">
                  Coste: <strong>{{ formatUnitCost(prepCost(supply)!.unitCost!, supply.unit) }}</strong>, calculado con su receta
                  ({{ formatCop(prepCost(supply)!.total) }} por tanda de {{ formatQty(prepCost(supply)!.yieldQty, supply.unit) }}).
                </template>
                <template v-else>Coste: <strong>sin calcular</strong>, a algún ingrediente le falta el precio.</template>
              </p>
              <ul class="muted prep-cost-lines">
                <li v-for="l in prepCost(supply)!.lines" :key="l.name">
                  {{ formatQty(l.qty, l.unit) }} {{ l.name }} ·
                  <span v-if="l.cost != null">{{ formatCop(l.cost) }}</span>
                  <button v-else type="button" class="link-button no-price" @click="showNoPrice">sin precio</button>
                </li>
              </ul>
              <button type="button" class="link-button" @click="editRecipe(supply.id)">Editar receta</button>
            </div>
            <p v-if="panelError" class="error">{{ panelError }}</p>
            <div class="actions">
              <button class="button" type="submit" :disabled="saving">{{ saving ? "Guardando…" : "Guardar" }}</button>
              <button class="button secondary cancel" type="button" @click="close"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
              <button class="button secondary push" type="button" :disabled="saving" @click="toggleActive(supply)">
                {{ supply.active ? "Desactivar" : "Activar" }}
              </button>
              <button class="button secondary delete" type="button" :disabled="saving" @click="remove(supply)"><Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Borrar</button>
            </div>
          </form>

          <!-- Historial -->
          <div v-else-if="openId === supply.id && mode === 'historial'" class="panel">
            <p v-if="movementsLoading && !movements.length" class="muted">Cargando movimientos…</p>
            <EmptyState v-else-if="!movements.length" compact :icon="History" title="Sin movimientos todavía" />
            <ul class="movements">
              <li v-for="m in movements" :key="m.id">
                <span class="mv-delta" :class="{ neg: m.delta < 0 }">{{ formatDelta(m.delta, supply.unit) }}</span>
                <span class="mv-info">
                  <strong>{{ REASON_LABELS[m.reason] }}</strong>
                  <template v-if="m.reason === 'conteo' && m.countedQty !== null"> · contado {{ formatQty(m.countedQty, supply.unit) }}</template>
                  <template v-if="m.orderCode"> · pedido <span class="code">{{ m.orderCode }}</span></template>
                  <template v-if="m.note"> · {{ m.note }}</template>
                  <span class="muted mv-meta">{{ formatDateTime(m.createdAt) }}{{ m.staffName ? ` · ${m.staffName}` : "" }}</span>
                </span>
              </li>
            </ul>
            <button v-if="hasMoreMovements" class="button secondary small" type="button" :disabled="movementsLoading" @click="loadMovements(supply, true)">
              Ver más
            </button>
          </div>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import EmptyState from "~/components/EmptyState.vue";
import { History, Package, SearchX, Trash2, X } from "lucide-vue-next";
import {
  ADJUST_STOCK,
  CREATE_SUPPLY,
  DELETE_SUPPLY,
  formatDelta,
  formatCop,
  formatQty,
  formatUnitCost,
  preparationCost,
  REASON_LABELS,
  PREPARATIONS_QUERY,
  RECORD_ENTRY,
  RECORD_PRODUCTION,
  RECORD_WASTE,
  SET_SUPPLY_ACTIVE,
  SUPPLIES_QUERY,
  SUPPLY_MOVEMENTS_QUERY,
  UPDATE_SUPPLY,
  useInventoryView,
  type Preparation,
  type StockMovement,
  type Supply,
  type SupplyForm,
} from "~/composables/useInventory";
import { useStoreTime } from "~/composables/useStoreTime";
import QtyInput from "~/components/QtyInput.vue";
import SupplyFields from "~/components/SupplyFields.vue";

const props = defineProps<{ isGestion: boolean }>();
const { formatDateTime } = useStoreTime();

const { result, loading, refetch } = useQuery<{ supplies: Supply[] }>(SUPPLIES_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const supplies = computed(() => result.value?.supplies ?? []);
// Sugerencias de categoria: las que ya se usan mas estas, aunque aun no tengan ningun insumo.
const SUGGESTED_CATEGORIES = ["Condimentos y aliños", "Elaboraciones"];
const categories = computed(() =>
  [...new Set([...supplies.value.map((s) => s.category).filter(Boolean), ...SUGGESTED_CATEGORIES])].sort((a, b) => a.localeCompare(b, "es"))
);

function normalize(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

// Primero lo que esta bajo minimo; luego por categoria; los desactivados al final (solo gestion).
const groups = computed(() => {
  const q = normalize(search.value.trim());
  const visible = supplies.value.filter(
    (s) =>
      (s.active || props.isGestion) &&
      (!q || normalize(s.name).includes(q)) &&
      (!onlyNoPrice.value || (s.active && s.unitCostCents == null))
  );
  const low = visible.filter((s) => s.active && s.low);
  const byCategory = new Map<string, Supply[]>();
  for (const s of visible) {
    if (!s.active || s.low) continue;
    const key = s.category || "Sin categoría";
    byCategory.set(key, [...(byCategory.get(key) ?? []), s]);
  }
  const inactive = visible.filter((s) => !s.active);
  return [
    ...(low.length ? [{ title: "Bajo mínimo", items: low, low: true }] : []),
    ...[...byCategory.entries()].map(([title, items]) => ({ title, items, low: false })),
    ...(inactive.length ? [{ title: "Desactivados", items: inactive, low: false }] : []),
  ];
});

const search = ref("");
const saving = ref(false);
// Gestion: insumos activos sin precio de referencia (sin el, las recetas que los usan no se costean).
const onlyNoPrice = useState("lq-supplies-no-price", () => false);
const noPriceCount = computed(() => supplies.value.filter((s) => s.active && s.unitCostCents == null).length);

// Elaboraciones (guacamole...): las que tienen receta por tanda se pueden "Producir".
const { result: prepResult } = useQuery<{ preparations: Preparation[] }>(PREPARATIONS_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
function prepFor(supplyId: string) {
  return prepResult.value?.preparations.find((p) => p.supply.id === supplyId) ?? null;
}

// Coste de una elaboracion con su receta por tanda (con los precios actuales de los ingredientes).
function prepCost(supply: Supply) {
  const prep = prepFor(supply.id);
  return prep ? preparationCost(prep, supplies.value) : null;
}

// «Editar receta»: a Recetas, con esta elaboracion abierta (ver InventoryPreparations).
const activeView = useInventoryView();
const editPreparation = useState("lq-edit-preparation", () => "");
function editRecipe(supplyId: string) {
  editPreparation.value = supplyId;
  activeView.value = "recetas";
}
function showNoPrice() {
  close();
  onlyNoPrice.value = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// --- Alta ---
const emptyForm = (): SupplyForm => ({ name: "", unit: "g", category: "", minStock: 0, packPriceCents: null, packQty: null });
const creating = ref(false);
const form = ref<SupplyForm>(emptyForm());
const initialStock = ref<number | null>(null);
const formError = ref("");
const { mutate: createSupply } = useMutation(CREATE_SUPPLY);

function startCreate() {
  close();
  form.value = emptyForm();
  initialStock.value = null;
  formError.value = "";
  creating.value = true;
}

function supplyInput() {
  if (form.value.minStock === null) throw new Error("Indica el stock mínimo (0 si no quieres aviso)");
  const { packPriceCents, packQty } = form.value;
  if ((packPriceCents == null) !== (packQty == null)) {
    throw new Error("Para el precio indica lo que cuesta el paquete y cuánto trae (o deja los dos vacíos)");
  }
  return {
    name: form.value.name,
    unit: form.value.unit,
    category: form.value.category,
    minStock: form.value.minStock,
    packPriceCents,
    packQty,
  };
}

async function saveNew() {
  saving.value = true;
  formError.value = "";
  try {
    await createSupply({ input: supplyInput(), initialStock: initialStock.value });
    creating.value = false;
    await refetch();
  } catch (err: any) {
    formError.value = err?.message ?? "No se pudo crear el insumo";
  } finally {
    saving.value = false;
  }
}

// --- Paneles por fila (uno abierto a la vez) ---
type Mode = "entrada" | "merma" | "ajuste" | "producir" | "editar" | "historial";
const openId = ref("");
const mode = ref<Mode>("entrada");
const qty = ref<number | null>(null);
const note = ref("");
const panelError = ref("");

function isOpen(supply: Supply, m: Mode) {
  return openId.value === supply.id && mode.value === m;
}
function close() {
  openId.value = "";
  panelError.value = "";
}
function toggle(supply: Supply, m: Mode) {
  if (isOpen(supply, m)) return close();
  creating.value = false;
  openId.value = supply.id;
  mode.value = m;
  qty.value = null;
  note.value = "";
  panelError.value = "";
  if (m === "editar") {
    form.value = {
      name: supply.name,
      unit: supply.unit,
      category: supply.category,
      minStock: supply.minStock,
      packPriceCents: supply.packPriceCents,
      packQty: supply.packQty,
    };
  }
  if (m === "historial") loadMovements(supply, false);
}

const movementLabel = computed(() =>
  mode.value === "entrada" ? "Cantidad que entra" : mode.value === "merma" ? "Cantidad perdida" : "Corrección (negativa para restar)"
);
const canSaveMovement = computed(() => {
  if (qty.value === null) return false;
  if (mode.value === "ajuste") return qty.value !== 0 && !!note.value.trim();
  if (mode.value === "merma") return qty.value > 0 && !!note.value.trim();
  return qty.value > 0;
});

const { mutate: recordEntry } = useMutation(RECORD_ENTRY);
const { mutate: recordWaste } = useMutation(RECORD_WASTE);
const { mutate: adjustStock } = useMutation(ADJUST_STOCK);

async function saveMovement(supply: Supply) {
  if (!canSaveMovement.value || qty.value === null) return;
  saving.value = true;
  panelError.value = "";
  try {
    const noteValue = note.value.trim();
    if (mode.value === "entrada") await recordEntry({ supplyId: supply.id, qty: qty.value, note: noteValue || null });
    else if (mode.value === "merma") await recordWaste({ supplyId: supply.id, qty: qty.value, note: noteValue });
    else await adjustStock({ supplyId: supply.id, delta: qty.value, note: noteValue });
    close();
  } catch (err: any) {
    panelError.value = err?.message ?? "No se pudo guardar";
  } finally {
    saving.value = false;
  }
}

// --- Produccion ---
// Al pulsar ×1/×2 se rellena la cantidad: la clave fuerza a QtyInput a mostrar el valor nuevo.
const qtyKey = ref(0);
function setBatches(supply: Supply, n: number) {
  const prep = prepFor(supply.id);
  if (!prep) return;
  qty.value = prep.yieldQty * n;
  qtyKey.value++;
}
// Lo que se va a gastar de cada ingrediente (con el stock actual, para ver si falta algo).
const productionPreview = computed(() => {
  const prep = openId.value && mode.value === "producir" ? prepFor(openId.value) : null;
  if (!prep || !qty.value || qty.value <= 0) return [];
  const factor = qty.value / prep.yieldQty;
  return prep.lines.map((l) => {
    const current = supplies.value.find((s) => s.id === l.supply.id) ?? l.supply;
    const used = Math.round(l.qty * factor * 100) / 100;
    return { supply: current, qty: used, short: used > current.stock };
  });
});

const { mutate: recordProduction } = useMutation(RECORD_PRODUCTION);
async function saveProduction(supply: Supply) {
  if (!qty.value || qty.value <= 0) return;
  saving.value = true;
  panelError.value = "";
  try {
    await recordProduction({ supplyId: supply.id, qty: qty.value, note: note.value.trim() || null });
    close();
  } catch (err: any) {
    panelError.value = err?.message ?? "No se pudo registrar la producción";
  } finally {
    saving.value = false;
  }
}

// --- Edicion (gestion) ---
const { mutate: updateSupply } = useMutation(UPDATE_SUPPLY);
const { mutate: setActive } = useMutation(SET_SUPPLY_ACTIVE);
const { mutate: deleteSupply } = useMutation(DELETE_SUPPLY);

async function runPanel(action: () => Promise<unknown>, fallback: string) {
  saving.value = true;
  panelError.value = "";
  try {
    await action();
    close();
  } catch (err: any) {
    panelError.value = err?.message ?? fallback;
  } finally {
    saving.value = false;
  }
}
function saveEdit(supply: Supply) {
  return runPanel(() => updateSupply({ id: supply.id, input: supplyInput() }), "No se pudo guardar el insumo");
}
function toggleActive(supply: Supply) {
  return runPanel(() => setActive({ id: supply.id, active: !supply.active }), "No se pudo cambiar el estado");
}
function remove(supply: Supply) {
  return runPanel(async () => {
    await deleteSupply({ id: supply.id });
    await refetch();
  }, "No se pudo borrar el insumo");
}

// --- Historial ---
const PAGE = 20;
const movements = ref<StockMovement[]>([]);
const movementsLoading = ref(false);
const hasMoreMovements = ref(false);

async function loadMovements(supply: Supply, more: boolean) {
  movementsLoading.value = true;
  if (!more) movements.value = [];
  try {
    const { data } = await useNuxtApp().$apollo.defaultClient.query({
      query: SUPPLY_MOVEMENTS_QUERY,
      variables: { supplyId: supply.id, limit: PAGE, offset: more ? movements.value.length : 0 },
      fetchPolicy: "network-only",
    });
    const page: StockMovement[] = data.supplyMovements;
    movements.value = [...movements.value, ...page];
    hasMoreMovements.value = page.length === PAGE;
  } catch (err: any) {
    panelError.value = err?.message ?? "No se pudo cargar el historial";
  } finally {
    movementsLoading.value = false;
  }
}
</script>

<style scoped>
.toolbar { display: flex; gap: 8px 14px; margin-bottom: 14px; align-items: center; flex-wrap: wrap; }
.prep-cost { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; border: 1px solid var(--border-strong); border-radius: 10px; font-size: 14px; }
.prep-cost p { margin: 0; }
.prep-cost-lines { margin: 0; padding-left: 18px; font-size: 13.5px; }
.link-button { align-self: flex-start; border: none; background: none; padding: 0; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
.link-button.no-price { color: #e0b252; }
.toolbar .search { flex: 1 1 220px; width: auto; }
.no-price { color: #e0b252; }
.no-price-filter { display: flex; align-items: center; gap: 8px; font-size: 14px; white-space: nowrap; }
.search, .field input {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}
.supply-form { display: flex; flex-direction: column; gap: 12px; margin-bottom: 18px; }
.supply-form h3 { margin: 0; }
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.error { color: var(--danger); margin: 0; font-size: 14px; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.actions .push { margin-left: auto; }

.group { margin-bottom: 20px; }
.group h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--text-muted); margin: 0 0 6px; }
.group h3.low-title { color: var(--danger); }
.supply-list { list-style: none; padding: 0; margin: 0; }
/* Con todo el ancho (menu lateral): dos columnas de insumos; el abierto ocupa las dos */
@media (min-width: 900px) and (orientation: landscape) {
  body:has(.staff-sidebar) .supply-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 28px; align-items: start; }
  body:has(.staff-sidebar) .supply-row.open { grid-column: 1 / -1; }
}
.supply-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 0 10px 10px;
  border-bottom: 1px solid var(--border);
  border-left: 3px solid transparent;
}
.supply-row.low { border-left-color: var(--danger); }
.supply-row.low .supply-qty strong { color: var(--danger); }
.supply-row.inactive { opacity: 0.6; }
.supply-main { display: flex; flex-direction: column; min-width: 0; flex: 1 1 180px; }
.supply-name {
  border: none;
  background: none;
  padding: 0;
  font: inherit;
  font-weight: 600;
  color: inherit;
  text-align: left;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.supply-name:hover { color: var(--accent); }
.supply-qty { font-size: 14px; }
.row-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.button.small { padding: 6px 10px; font-size: 13px; min-height: 36px; }

.produce-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
.preview { list-style: none; padding: 0; margin: 0; font-size: 14px; display: flex; flex-direction: column; gap: 2px; }
.preview li.short { color: var(--danger); }
.note-input {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}
.panel { flex-basis: 100%; display: flex; flex-direction: column; gap: 10px; padding: 10px 10px 4px 0; }
.movements { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.movements li { display: grid; grid-template-columns: 6.5em minmax(0, 1fr); gap: 10px; font-size: 14px; }
.mv-delta { font-weight: 700; color: var(--accent-strong); text-align: right; white-space: nowrap; }
.mv-delta.neg { color: var(--text); }
.mv-info { overflow-wrap: anywhere; }
.mv-meta { display: block; font-size: 12.5px; }
.code { font-family: ui-monospace, monospace; font-weight: 700; color: var(--accent); }
</style>
