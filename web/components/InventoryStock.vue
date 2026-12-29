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
        <li v-for="supply in group.items" :key="supply.id" class="supply-row" :class="{ low: supply.low && supply.active, inactive: !supply.active }">
          <button type="button" class="supply-name" aria-haspopup="dialog" @click="openAction(supply, 'historial')">
            {{ supply.name }}
          </button>
          <strong class="supply-stock" title="Stock disponible">{{ formatQty(supply.stock, supply.unit) }}</strong>
          <span class="supply-meta">
            <span class="muted">mín. {{ formatQty(supply.minStock, supply.unit) }}</span>
            <template v-if="isGestion && supply.active">
              <span v-if="supply.unitCostCents != null" class="muted"> · {{ formatUnitCost(supply.unitCostCents, supply.unit) }}</span>
              <span v-else class="no-price"> · sin precio</span>
            </template>
          </span>
          <div class="row-actions">
            <template v-if="supply.active">
              <button v-if="prepFor(supply.id)" type="button" class="button secondary small icon-action" title="Producir" :aria-label="`Producir: ${supply.name}`" aria-haspopup="dialog" @click="openAction(supply, 'producir')"><CookingPot :size="18" :stroke-width="1.8" aria-hidden="true" /></button>
              <!-- Una elaboracion no se compra: se produce -->
              <button v-if="!prepFor(supply.id)" type="button" class="button secondary small icon-action" title="Entrada" :aria-label="`Entrada: ${supply.name}`" aria-haspopup="dialog" @click="openAction(supply, 'entrada')"><Plus :size="18" :stroke-width="1.8" aria-hidden="true" /></button>
              <button type="button" class="button secondary small icon-action" title="Merma" :aria-label="`Merma: ${supply.name}`" aria-haspopup="dialog" @click="openAction(supply, 'merma')"><Minus :size="18" :stroke-width="1.8" aria-hidden="true" /></button>
              <button type="button" class="button secondary small icon-action" title="Ajuste" :aria-label="`Ajuste: ${supply.name}`" aria-haspopup="dialog" @click="openAction(supply, 'ajuste')"><SlidersHorizontal :size="18" :stroke-width="1.8" aria-hidden="true" /></button>
            </template>
            <button v-if="isGestion" type="button" class="button secondary small icon-action" title="Editar" :aria-label="`Editar: ${supply.name}`" aria-haspopup="dialog" @click="openAction(supply, 'editar')"><Pencil :size="18" :stroke-width="1.8" aria-hidden="true" /></button>
          </div>
        </li>
      </ul>
    </section>

    <!-- Accion de un insumo (entrada, merma, ajuste, producir, editar) o su historial: en un modal -->
    <dialog
      ref="actionDialog"
      class="action-dialog"
      :class="{ wide: mode === 'editar' }"
      tabindex="-1"
      aria-labelledby="stock-action-title"
      @click.self="dismiss"
      @cancel="onDialogCancel"
      @close="onDialogClose"
    >
      <template v-if="actionShown && openSupply">
        <div class="dialog-head">
          <div class="dialog-title">
            <h2 id="stock-action-title">{{ MODE_LABELS[mode] }} · {{ openSupply.name }}</h2>
            <span class="muted">Hay {{ formatQty(openSupply.stock, openSupply.unit) }} · mín. {{ formatQty(openSupply.minStock, openSupply.unit) }}</span>
          </div>
          <button type="button" class="dialog-close" aria-label="Cerrar" :disabled="saving" @click="dismiss"><X :size="22" :stroke-width="2" aria-hidden="true" /></button>
        </div>

        <!-- Entrada / merma / ajuste -->
        <form v-if="['entrada', 'merma', 'ajuste'].includes(mode)" class="panel" @submit.prevent="saveMovement(openSupply)">
          <label class="field">
            <span class="muted">{{ movementLabel }}</span>
            <QtyInput v-model="qty" :unit="openSupply.unit" :allow-negative="mode === 'ajuste'" :placeholder="mode === 'ajuste' ? 'Ej. -250 o 250' : '0'" :aria-label="movementLabel" />
          </label>
          <label class="field">
            <span class="muted">{{ mode === "entrada" ? "Nota (opcional: proveedor, factura…)" : "Motivo" }}</span>
            <input v-model="note" type="text" maxlength="200" :placeholder="mode === 'merma' ? 'Ej. leche cortada, vaso roto' : ''" />
          </label>
          <p v-if="panelError" class="error">{{ panelError }}</p>
          <div class="actions">
            <button class="button" type="submit" :disabled="saving || !canSaveMovement">{{ saving ? "Guardando…" : "Guardar" }}</button>
            <button class="button secondary cancel" type="button" @click="dismiss"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
          </div>
        </form>

        <!-- Producir una elaboracion: resta los ingredientes en proporcion a la tanda -->
        <form v-else-if="mode === 'producir' && prepFor(openSupply.id)" class="panel" @submit.prevent="saveProduction(openSupply)">
          <div class="produce-row">
            <QtyInput :key="qtyKey" v-model="qty" :unit="openSupply.unit" large-unit aria-label="Cantidad producida" placeholder="Cantidad producida" />
            <button
              v-for="n in [1, 2]"
              :key="n"
              type="button"
              class="button secondary small"
              :title="`${n} tanda${n > 1 ? 's' : ''}: ${formatQty(prepFor(openSupply.id)!.yieldQty * n, openSupply.unit)}`"
              @click="setBatches(openSupply, n)"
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
            <button class="button secondary cancel" type="button" @click="dismiss"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
          </div>
        </form>

        <!-- Editar (gestion) -->
        <form v-else-if="mode === 'editar'" class="panel" @submit.prevent="saveEdit(openSupply)">
          <SupplyFields v-model="form" :categories="categories" :price-updated-at="openSupply.priceUpdatedAt" :hide-price="!!prepFor(openSupply.id) || !!openSupply.supplierPriceId" />
          <SupplyOffers v-if="!prepFor(openSupply.id)" :key="openSupply.id" :supply="openSupply" />
          <!-- Elaboracion: no se compra, su coste sale de su receta por tanda -->
          <div v-if="prepCost(openSupply)" class="prep-cost">
            <p>
              <template v-if="prepCost(openSupply)!.unitCost != null">
                Coste: <strong>{{ formatUnitCost(prepCost(openSupply)!.unitCost!, openSupply.unit) }}</strong>, calculado con su receta
                ({{ formatCop(prepCost(openSupply)!.total) }} por tanda de {{ formatQty(prepCost(openSupply)!.yieldQty, openSupply.unit) }}).
              </template>
              <template v-else>Coste: <strong>sin calcular</strong>, a algún ingrediente le falta el precio.</template>
            </p>
            <ul class="muted prep-cost-lines">
              <li v-for="l in prepCost(openSupply)!.lines" :key="l.name">
                {{ formatQty(l.qty, l.unit) }} {{ l.name }} ·
                <span v-if="l.cost != null">{{ formatCop(l.cost) }}</span>
                <button v-else type="button" class="link-button no-price" @click="showNoPrice">sin precio</button>
              </li>
            </ul>
            <button type="button" class="link-button" @click="editRecipe(openSupply.id)">Editar receta</button>
          </div>
          <p v-if="panelError" class="error">{{ panelError }}</p>
          <div class="actions">
            <button class="button" type="submit" :disabled="saving">{{ saving ? "Guardando…" : "Guardar" }}</button>
            <button class="button secondary cancel" type="button" @click="dismiss"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
            <button class="button secondary push" type="button" :disabled="saving" @click="toggleActive(openSupply)">
              {{ openSupply.active ? "Desactivar" : "Activar" }}
            </button>
            <button class="button secondary delete" type="button" :disabled="saving" @click="remove(openSupply)"><Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Borrar</button>
          </div>
        </form>

        <!-- Historial -->
        <div v-else-if="mode === 'historial'" class="panel">
          <p v-if="movementsLoading && !movements.length" class="muted">Cargando movimientos…</p>
          <EmptyState v-else-if="!movements.length" compact :icon="History" title="Sin movimientos todavía" />
          <ul class="movements">
            <li v-for="m in movements" :key="m.id">
              <span class="mv-delta" :class="{ neg: m.delta < 0 }">{{ formatDelta(m.delta, openSupply.unit) }}</span>
              <span class="mv-info">
                <strong>{{ REASON_LABELS[m.reason] }}</strong>
                <template v-if="m.reason === 'conteo' && m.countedQty !== null"> · contado {{ formatQty(m.countedQty, openSupply.unit) }}</template>
                <template v-if="m.orderCode"> · pedido <span class="code">{{ m.orderCode }}</span></template>
                <template v-if="m.note"> · {{ m.note }}</template>
                <span class="muted mv-meta">{{ formatDateTime(m.createdAt) }}{{ m.staffName ? ` · ${m.staffName}` : "" }}</span>
              </span>
            </li>
          </ul>
          <button v-if="hasMoreMovements" class="button secondary small" type="button" :disabled="movementsLoading" @click="loadMovements(openSupply, true)">
            Ver más
          </button>
        </div>
      </template>
    </dialog>
  </div>
</template>

<script setup lang="ts">
import EmptyState from "~/components/EmptyState.vue";
import { CookingPot, History, Minus, Package, Pencil, Plus, SearchX, SlidersHorizontal, Trash2, X } from "lucide-vue-next";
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
  useRefreshCostAlerts,
  type Preparation,
  type StockMovement,
  type Supply,
  type SupplyForm,
} from "~/composables/useInventory";
import { useDialogContent } from "~/composables/useDialogContent";
import { useStoreTime } from "~/composables/useStoreTime";
import QtyInput from "~/components/QtyInput.vue";
import SupplyFields from "~/components/SupplyFields.vue";
import SupplyOffers from "~/components/SupplyOffers.vue";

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

/** Con proveedor habitual el precio no se manda: sale del suyo. */
function supplyInput(fromSupplier = false) {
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
    ...(fromSupplier ? {} : { packPriceCents, packQty }),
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

// --- Accion sobre un insumo, en un modal ---
type Mode = "entrada" | "merma" | "ajuste" | "producir" | "editar" | "historial";
const MODE_LABELS: Record<Mode, string> = {
  entrada: "Entrada",
  merma: "Merma",
  ajuste: "Ajuste",
  producir: "Producir",
  editar: "Editar",
  historial: "Historial",
};
const openId = ref("");
const actionOpen = ref(false);
// Si se borra, se sigue viendo hasta que el modal acaba de cerrarse
const openSupply = computed<Supply | null>((old) => supplies.value.find((s) => s.id === openId.value) ?? (old?.id === openId.value ? old : null));
const mode = ref<Mode>("entrada");
const qty = ref<number | null>(null);
const note = ref("");
const panelError = ref("");

const actionDialog = ref<HTMLDialogElement | null>(null);
const actionShown = useDialogContent(actionDialog, () => actionOpen.value, { focusDialog: true });

function close() {
  actionOpen.value = false;
}
/** Cerrar sin guardar (X, Cancelar, Esc o el fondo); no mientras se guarda. */
function dismiss() {
  if (!saving.value) close();
}
function onDialogCancel(event: Event) {
  if (saving.value) event.preventDefault();
}
function onDialogClose() {
  if (actionOpen.value && !actionDialog.value?.open) close();
}
function openAction(supply: Supply, m: Mode) {
  creating.value = false;
  openId.value = supply.id;
  actionOpen.value = true;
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
const refreshCostAlerts = useRefreshCostAlerts();
function saveEdit(supply: Supply) {
  return runPanel(async () => {
    await updateSupply({ id: supply.id, input: supplyInput(!!supply.supplierPriceId) });
    refreshCostAlerts();
  }, "No se pudo guardar el insumo");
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
/* El stock, destacado en la esquina de arriba a la derecha; debajo, el minimo y los botones */
.supply-row {
  display: grid;
  /* Tres columnas: los botones ocupan dos, y asi el nombre no se queda con el ancho del minimo */
  grid-template-columns: minmax(0, 1fr) auto auto;
  grid-template-areas: "name name stock" "meta actions actions";
  align-items: center;
  gap: 6px 12px;
  padding: 10px 0 10px 10px;
  border-bottom: 1px solid var(--border);
  border-left: 3px solid transparent;
}
.supply-row.low { border-left-color: var(--danger); }
.supply-row.low .supply-stock { color: var(--danger); }
.supply-row.inactive { opacity: 0.6; }
.supply-name {
  grid-area: name;
  align-self: start;
  min-width: 0;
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
.supply-stock {
  grid-area: stock;
  align-self: start;
  justify-self: end;
  font-family: var(--font-futura-text);
  font-weight: 900;
  font-size: 22px;
  line-height: 1.1;
  white-space: nowrap;
}
.supply-meta { grid-area: meta; min-width: 0; font-size: 14px; }
.row-actions { grid-area: actions; justify-content: flex-end; display: flex; gap: 6px; flex-wrap: wrap; }
.button.small { padding: 6px 10px; font-size: 13px; min-height: 36px; }
/* Solo icono (el nombre, en el title) */
.button.icon-action { min-width: 44px; min-height: 40px; }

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
.action-dialog {
  width: min(460px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  overscroll-behavior: contain;
}
.action-dialog.wide { width: min(640px, calc(100vw - 32px)); }
.action-dialog:focus { outline: none; }
.action-dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
.dialog-head { position: sticky; top: 0; z-index: 1; display: flex; align-items: flex-start; gap: 10px; padding: 16px 12px 10px 20px; background: var(--surface); }
.dialog-title { flex: 1; min-width: 0; }
.dialog-title h2 { margin: 0; font-size: 20px; overflow-wrap: anywhere; }
.dialog-close { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; margin-top: -8px; border: none; border-radius: 8px; background: transparent; color: var(--text-muted); cursor: pointer; }
.dialog-close:hover { color: var(--text); }
.panel { display: flex; flex-direction: column; gap: 12px; padding: 4px 20px 20px; }

/* Tablet (y pantallas anchas): cuatro columnas (tres en vertical), cada insumo en su ficha con los botones al pie */
.stock-view { container-type: inline-size; }
@container (min-width: 640px) {
  .supply-list { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; }
  .supply-row {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas: "name stock" "meta meta" "actions actions";
    grid-template-rows: auto 1fr auto;
    align-items: start;
    gap: 2px 10px;
    min-width: 0;
    padding: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  .supply-row.low { border-left: 3px solid var(--danger); }
  .row-actions { flex-wrap: nowrap; margin-top: 8px; }
  .row-actions .button { flex: 1 1 0; min-width: 0; padding-left: 4px; padding-right: 4px; }
}
/* Tablet en vertical: tres columnas */
@container (min-width: 640px) and (max-width: 899px) {
  .supply-list { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  /* Fichas estrechas: que una cantidad larga no parta el nombre */
  .supply-row { column-gap: 8px; }
  .supply-stock { font-size: 18px; line-height: 1.3; }
}
.movements { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 8px; }
.movements li { display: grid; grid-template-columns: 6.5em minmax(0, 1fr); gap: 10px; font-size: 14px; }
.mv-delta { font-weight: 700; color: var(--accent-strong); text-align: right; white-space: nowrap; }
.mv-delta.neg { color: var(--text); }
.mv-info { overflow-wrap: anywhere; }
.mv-meta { display: block; font-size: 12.5px; }
.code { font-family: ui-monospace, monospace; font-weight: 700; color: var(--accent); }
</style>
