<template>
  <div class="changes">
    <!-- Subidas sin revisar: que insumo, cuanto y a que productos les baja el margen -->
    <section v-if="alerts.length" class="stack" aria-label="Subidas por revisar">
      <div class="head">
        <h3>Por revisar</h3>
        <button class="button secondary small" type="button" @click="goToSection('precios')">
          <Tags :size="15" :stroke-width="1.8" aria-hidden="true" /> Subir precios de la carta
        </button>
      </div>
      <article v-for="a in alerts" :key="a.supplyId" class="card alert">
        <div class="head">
          <p class="title">
            <strong>{{ a.supplyName }}</strong>
            <span class="up tabular-nums">{{ percent(a.fromUnitCents, a.toUnitCents) }}</span>
            <span class="muted tabular-nums">{{ formatUnitCost(a.fromUnitCents, a.unit) }} → {{ formatUnitCost(a.toUnitCents, a.unit) }} · {{ formatDay(a.at) }}</span>
          </p>
          <button class="button secondary small" type="button" :disabled="saving" :aria-label="`Marcar ${a.supplyName} como revisado`" @click="review(a)">
            <Check :size="15" :stroke-width="2.2" aria-hidden="true" /> Revisado
          </button>
        </div>
        <p v-if="!a.products.length" class="muted hint">No está en la receta de ningún producto.</p>
        <template v-else>
          <ul class="products">
            <li v-for="p in shownProducts(a)" :key="p.menuItemId">
              <span class="name">
                {{ p.name }}<span v-if="p.option" class="muted"> · {{ p.option }}</span>
                <span v-if="p.incomplete" class="incomplete" title="A otro insumo le falta el precio: el margen real es menor"> · incompleto</span>
              </span>
              <span class="muted tabular-nums">coste +{{ formatCop(p.toCents - p.fromCents) }}</span>
              <span class="tabular-nums margin">margen {{ margin(p, p.fromCents) }} → <strong :class="{ bad: p.toCents > p.priceCents }">{{ margin(p, p.toCents) }}</strong></span>
            </li>
          </ul>
          <button v-if="a.products.length > FEW" class="link" type="button" :aria-expanded="expanded.has(a.supplyId)" @click="toggle(expanded, a.supplyId)">
            {{ expanded.has(a.supplyId) ? "Ver menos" : `Ver los ${a.products.length} productos` }}
          </button>
        </template>
      </article>
    </section>
    <p v-if="actionError" class="error">{{ actionError }}</p>

    <!-- Historial -->
    <section class="stack" aria-label="Historial">
      <div v-if="changes.length" class="head">
        <h3>Historial</h3>
        <div class="filters">
          <input v-model="search" type="search" placeholder="Buscar" aria-label="Buscar en el historial" />
          <select v-model="by" aria-label="Agrupar">
            <option value="insumo">Por insumo</option>
            <option value="proveedor">Por proveedor</option>
          </select>
        </div>
      </div>
      <p v-if="loading && !result" class="muted">Cargando…</p>
      <p v-else-if="error" class="error">No se pudieron cargar los cambios.</p>
      <EmptyState v-else-if="!changes.length" :icon="History" title="Aún no hay cambios de precio">
        Cuando cambies el precio de un proveedor o el coste de un insumo, aquí verás cuánto sube y a qué productos afecta.
      </EmptyState>
      <EmptyState v-else-if="!groups.length" :icon="Search" title="Ningún cambio coincide" compact />
      <CollapsibleGroup v-for="g in groups" :key="g.id" :title="g.name" :open="open.has(g.id)" @update:open="toggle(open, g.id)">
        <template #meta>
          <span class="tabular-nums" :class="{ up: g.change > 0.0005, down: g.change < -0.0005 }">{{ formatPercent(g.change) }}</span>
          <span class="muted"> · {{ g.items.length }} {{ g.items.length === 1 ? "cambio" : "cambios" }}</span>
        </template>
        <ul class="events">
          <li v-for="c in g.items" :key="c.id">
            <span class="muted day">{{ formatDay(c.at) }}</span>
            <span class="name">
              {{ by === "proveedor" ? c.product : c.supplierName ?? "Precio puesto a mano" }}
              <span v-if="c.kind === 'habitual'" class="muted"> · nuevo coste habitual</span>
            </span>
            <span class="tabular-nums">{{ amounts(c) }}</span>
            <span class="tabular-nums pct" :class="ratio(c) > 1 ? 'up' : 'down'">{{ formatPercent(ratio(c) - 1) }}</span>
          </li>
        </ul>
        <button v-if="by === 'proveedor' && g.supplierExists" class="link" type="button" @click="emit('open-supplier', g.id)">Ir al proveedor</button>
      </CollapsibleGroup>
      <p v-if="groups.length" class="muted hint">
        {{ by === "insumo" ? "El % es lo que ha cambiado el coste del insumo desde el primer cambio guardado." : "El % es la media de lo que han cambiado sus precios desde el primer cambio guardado." }}
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Check, History, Search, Tags } from "lucide-vue-next";
import CollapsibleGroup from "~/components/CollapsibleGroup.vue";
import EmptyState from "~/components/EmptyState.vue";
import { formatCop, formatUnitCost, useRefreshCostAlerts, type SupplyUnit } from "~/composables/useInventory";
import { goToSection } from "~/composables/useStaffSections";
import { normalizeText } from "~/composables/useFuzzySearch";

interface AlertProduct {
  menuItemId: string;
  name: string;
  priceCents: number;
  option: string | null;
  fromCents: number;
  toCents: number;
  incomplete: boolean;
}
interface CostAlert {
  supplyId: string;
  supplyName: string;
  unit: SupplyUnit;
  fromUnitCents: number;
  toUnitCents: number;
  at: string;
  changeIds: string[];
  products: AlertProduct[];
}
interface CostChange {
  id: string;
  kind: "precio" | "habitual" | "manual";
  at: string;
  affectsCost: boolean;
  supplyId: string | null;
  supplyName: string | null;
  unit: SupplyUnit | null;
  supplierId: string | null;
  supplierName: string | null;
  priceId: string | null;
  product: string | null;
  fromCents: number;
  toCents: number;
  fromUnitCents: number | null;
  toUnitCents: number | null;
}

const emit = defineEmits<{ "open-supplier": [id: string] }>();

const { result, loading, error, refetch } = useQuery<{ costAlerts: CostAlert[]; costChanges: CostChange[]; suppliers: { id: string }[] }>(
  gql`
    query CostChanges {
      costAlerts {
        supplyId supplyName unit fromUnitCents toUnitCents at changeIds
        products { menuItemId name priceCents option fromCents toCents incomplete }
      }
      costChanges {
        id kind at affectsCost supplyId supplyName unit supplierId supplierName priceId product fromCents toCents fromUnitCents toUnitCents
      }
      suppliers { id }
    }
  `,
  null,
  { fetchPolicy: "cache-and-network" }
);
const alerts = computed(() => result.value?.costAlerts ?? []);
const changes = computed(() => result.value?.costChanges ?? []);

// --- Por revisar ---
const FEW = 5;
const expanded = ref(new Set<string>());
const shownProducts = (a: CostAlert) => (expanded.value.has(a.supplyId) ? a.products : a.products.slice(0, FEW));
function toggle(set: Set<string>, id: string) {
  if (!set.delete(id)) set.add(id);
}
const margin = (p: AlertProduct, cost: number) => (p.priceCents ? `${Math.round((1 - cost / p.priceCents) * 1000) / 10} %`.replace(".", ",") : "—");

const saving = ref(false);
const actionError = ref("");
const refreshCostAlerts = useRefreshCostAlerts();
const { mutate: reviewChanges } = useMutation(gql`mutation ReviewCostChanges($ids: [ID!]!) { reviewCostChanges(ids: $ids) }`);
async function review(a: CostAlert) {
  saving.value = true;
  actionError.value = "";
  try {
    await reviewChanges({ ids: a.changeIds });
    await Promise.all([refetch(), refreshCostAlerts()]);
  } catch (err: any) {
    actionError.value = err?.message ?? "No se pudo guardar";
  } finally {
    saving.value = false;
  }
}

// --- Historial ---
const by = ref<"insumo" | "proveedor">("insumo");
const search = ref("");
const open = ref(new Set<string>());
watch(by, () => open.value.clear());

/** Por unidad si se sabe lo que trae: el paquete puede haber cambiado. */
const before = (c: CostChange) => c.fromUnitCents ?? c.fromCents;
const after = (c: CostChange) => c.toUnitCents ?? c.toCents;
const ratio = (c: CostChange) => (before(c) ? after(c) / before(c) : 1);
/** De un cambio mas antiguo al mas nuevo (la lista viene del mas nuevo al mas antiguo). */
const total = (items: CostChange[]) => (before(items[items.length - 1]) ? after(items[0]) / before(items[items.length - 1]) : 1) - 1;

function groupBy(items: CostChange[], key: (c: CostChange) => string) {
  const map = new Map<string, CostChange[]>();
  for (const c of items) map.set(key(c), [...(map.get(key(c)) ?? []), c]);
  return map;
}
const groups = computed(() => {
  const existing = new Set((result.value?.suppliers ?? []).map((s) => s.id));
  const supplies = by.value === "insumo";
  // Por insumo, lo que ha cambiado su coste; por proveedor, lo que ha cambiado lo que cobra.
  const items = changes.value.filter((c) => (supplies ? c.affectsCost && c.supplyId : c.kind === "precio" && c.supplierId));
  const q = normalizeText(search.value);
  return [...groupBy(items, (c) => (supplies ? c.supplyId! : c.supplierId!))]
    .map(([id, list]) => {
      const perPrice = [...groupBy(list, (c) => c.priceId ?? "").values()].map(total);
      return {
        id,
        name: (supplies ? list[0].supplyName : list[0].supplierName) ?? "",
        items: list,
        change: supplies ? total(list) : perPrice.reduce((a, b) => a + b, 0) / perPrice.length,
        supplierExists: existing.has(id),
      };
    })
    .filter((g) => !q || normalizeText(g.name).includes(q) || g.items.some((c) => normalizeText(`${c.product ?? ""} ${c.supplierName ?? ""}`).includes(q)))
    .sort((a, b) => b.change - a.change || a.name.localeCompare(b.name, "es"));
});

function amounts(c: CostChange) {
  if (by.value === "insumo" && c.unit && c.fromUnitCents != null && c.toUnitCents != null) {
    return `${formatUnitCost(c.fromUnitCents, c.unit)} → ${formatUnitCost(c.toUnitCents, c.unit)}`;
  }
  return `${formatCop(c.fromCents)} → ${formatCop(c.toCents)}`;
}
/** 0.123 -> "+12,3 %" */
function formatPercent(value: number) {
  const n = Math.round(value * 1000) / 10;
  return `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toLocaleString("es-CO")} %`;
}
const percent = (from: number, to: number) => formatPercent(from ? to / from - 1 : 0);
const formatDay = (iso: string) => new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
</script>

<style scoped>
.changes { display: flex; flex-direction: column; gap: 22px; }
.stack { display: flex; flex-direction: column; gap: 10px; }
.head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
h3, .title { margin: 0; }
.alert { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; }
.title { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 10px; min-width: 0; }
.up { color: var(--danger); font-weight: 700; }
.down { color: var(--accent); font-weight: 700; }
.bad { color: var(--danger); }
.incomplete { color: #e0b252; }
ul { list-style: none; margin: 0; padding: 0; }
.products li, .events li { display: grid; align-items: baseline; gap: 2px 14px; padding: 7px 0; border-top: 1px solid var(--border); font-size: 14px; }
.products li { grid-template-columns: minmax(0, 1fr) 130px 190px; }
.events li { grid-template-columns: max-content minmax(0, 1fr) auto 76px; }
.events li:first-child { border-top: none; }
.name { min-width: 0; overflow-wrap: anywhere; }
.margin, .pct { text-align: right; }
.day { white-space: nowrap; }
.filters { display: flex; gap: 8px; min-width: 0; }
.filters input { width: 180px; }
.filters select { width: auto; }
.filters input, .filters select { min-width: 0; padding: 9px 11px; border-radius: 8px; border: 1px solid var(--field-border); background: var(--surface); color: var(--text); font: inherit; font-size: 14.5px; }
.button.small { min-height: 32px; padding: 4px 12px; font-size: 13px; }
.link { align-self: flex-start; padding: 4px 0; border: none; background: none; color: var(--accent); font: inherit; font-size: 14px; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.hint { margin: 0; font-size: 13px; }
.error { margin: 0; color: var(--danger); }
@media (max-width: 760px) {
  .products li { grid-template-columns: 1fr auto; }
  .products .name, .events .name { grid-column: 1 / -1; }
  .events li { grid-template-columns: 1fr auto; }
  .events .day { grid-column: 1; }
  .events .name { order: -1; }
  .events .pct { grid-column: 2; }
  .filters { width: 100%; }
  .filters input { flex: 1; width: 0; }
  .filters select { flex: 1; width: 0; }
}
</style>
