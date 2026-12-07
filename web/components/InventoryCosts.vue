<template>
  <div class="costs-view">
    <p class="muted intro">
      Coste de <strong>materia prima</strong> de cada producto: su receta y sus personalizaciones por el precio
      de referencia de cada insumo (en «Stock» → Editar). Sin mano de obra ni gastos fijos. Si se puede pedir
      de varias formas, sale de la más barata a la más cara, y el % y el margen se calculan con la más cara
      (descontando el suplemento que se cobra). Como guía, hasta
      {{ FOOD_COST_OK }} % del precio va bien, hasta {{ FOOD_COST_WARN }} % hay que vigilarlo y por encima
      cuesta caro de hacer.
    </p>

    <!-- Cobertura: sin precio de todos los insumos el coste se queda corto -->
    <div v-if="costs.length" class="coverage card">
      <span><strong>{{ completeCount }}</strong> de {{ withRecipeCount }} productos con receta tienen el coste completo</span>
      <span v-if="noRecipeCount" class="muted">· {{ noRecipeCount }} sin receta</span>
      <button v-if="noPriceCount" type="button" class="link" @click="showNoPrice">
        {{ noPriceCount }} {{ noPriceCount === 1 ? "insumo" : "insumos" }} sin precio
      </button>
    </div>

    <div class="toolbar">
      <input v-model="search" class="search" type="search" autocomplete="off" placeholder="Buscar producto" aria-label="Buscar producto" />
      <label class="field-inline">
        <span class="muted">Ordenar</span>
        <select v-model="sort" aria-label="Ordenar">
          <option value="carta">Como la carta</option>
          <option value="pct">% de coste (mayor primero)</option>
          <option value="margin">Margen (menor primero)</option>
        </select>
      </label>
    </div>

    <p v-if="loading && !costs.length" class="muted">Calculando costes…</p>
    <p v-else-if="error" class="error">No se pudieron calcular los costes.</p>
    <EmptyState v-else-if="costs.length && !groups.length" :icon="SearchX" title="Ningún producto coincide" />

    <!-- Elaboraciones (guacamole...): no se venden, pero su coste entra en los productos que las llevan -->
    <section v-if="prepRows.length && !search.trim()" class="group">
      <h3>Elaboraciones</h3>
      <ul class="cost-list">
        <li v-for="r in prepRows" :key="r.id" class="cost-row prep-row">
          <div class="cost-main">
            <span class="cost-name">{{ r.name }}</span>
            <span class="cost-figures">
              <template v-if="r.cost.unitCost != null">
                <strong>{{ formatUnitCost(r.cost.unitCost, r.unit) }}</strong>
                <span class="muted">· {{ formatCop(r.cost.total) }} por tanda de {{ formatQty(r.cost.yieldQty, r.unit) }}</span>
              </template>
              <span v-else class="incomplete">Sin calcular, falta precio: {{ r.cost.missing.join(", ") }}</span>
            </span>
            <!-- De mas a menos caro: lo que mas pesa en el coste -->
            <span class="muted small">
              <template v-for="(l, k) in r.sortedLines" :key="l.id">{{ k ? " · " : "" }}{{ l.name }}
                <template v-if="l.cost != null">{{ formatCop(l.cost) }}<template v-if="r.cost.total > 0 && r.cost.unitCost != null"> ({{ Math.round((l.cost / r.cost.total) * 100) }} %)</template></template>
                <span v-else class="incomplete">sin precio</span></template>
            </span>
          </div>
        </li>
      </ul>
      <p class="muted small prep-hint">El coste por tanda se reparte entre lo que sale de ella. Se editan en Recetas → Elaboraciones.</p>
    </section>

    <section v-for="group in groups" :key="group.id" class="group">
      <h3 v-if="group.name">{{ group.name }}</h3>
      <ul class="cost-list">
        <li v-for="c in group.items" :key="c.menuItemId" class="cost-row" :class="{ unavailable: !c.available }">
          <div class="cost-main">
            <span class="cost-name">
              <Layers v-if="c.isCombo" :size="14" :stroke-width="2" aria-hidden="true" class="inline-icon" />
              {{ c.name }}
              <span v-if="c.onlyInCombos" class="muted tag">solo en combos</span>
              <span v-if="!c.available" class="muted tag">no disponible</span>
              <span v-if="sort !== 'carta'" class="muted tag">{{ c.categoryName }}</span>
            </span>
            <span v-if="!c.hasRecipe" class="missing">Sin receta</span>
            <span v-else class="cost-figures">
              <span>{{ formatCop(c.priceCents) }}</span>
              <span class="muted">coste</span>
              <strong>{{ costText(c) }}</strong>
              <span class="muted">margen</span>
              <strong :class="{ negative: c.priceCents - (c.costCents ?? 0) < 0 }">{{ formatCop(c.priceCents - (c.costCents ?? 0)) }}</strong>
              <span v-if="c.takeawayExtraCents > 0" class="muted">· para llevar +{{ formatCop(c.takeawayExtraCents) }}</span>
            </span>
            <span v-if="c.isCombo && c.separatePriceCents" class="muted small">
              Por separado {{ formatCop(c.separatePriceCents) }}<template v-if="c.separatePriceCents > c.priceCents">
                · el cliente ahorra {{ formatCop(c.separatePriceCents - c.priceCents) }}</template>
            </span>
            <span v-if="c.missing.length" class="incomplete small">Incompleto, falta: {{ c.missing.join(", ") }}</span>
          </div>
          <FoodCostChip :pct="c.hasRecipe ? foodCostPct(c.costCents, c.priceCents) : null" :incomplete="c.missing.length > 0" />
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import { Layers, SearchX } from "lucide-vue-next";
import EmptyState from "~/components/EmptyState.vue";
import FoodCostChip from "~/components/FoodCostChip.vue";
import {
  FOOD_COST_OK,
  FOOD_COST_WARN,
  foodCostPct,
  formatCop,
  formatQty,
  formatUnitCost,
  preparationCost,
  PREPARATIONS_QUERY,
  PRODUCT_COSTS_QUERY,
  SUPPLIES_QUERY,
  useInventoryView,
  type Preparation,
  type ProductCost,
  type Supply,
} from "~/composables/useInventory";
import { fuzzyScore } from "~/composables/useFuzzySearch";

const { result, loading, error } = useQuery<{ productCosts: ProductCost[] }>(PRODUCT_COSTS_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const { result: suppliesResult } = useQuery<{ supplies: Supply[] }>(SUPPLIES_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const costs = computed(() => result.value?.productCosts ?? []);

const { result: prepResult } = useQuery<{ preparations: Preparation[] }>(PREPARATIONS_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
}));
const prepRows = computed(() => {
  const supplies = suppliesResult.value?.supplies ?? [];
  return [...(prepResult.value?.preparations ?? [])]
    .sort((a, b) => a.supply.name.localeCompare(b.supply.name, "es"))
    .map((p) => {
      const cost = preparationCost(p, supplies);
      return {
        id: p.supply.id,
        name: p.supply.name,
        unit: p.supply.unit,
        cost,
        sortedLines: [...cost.lines].sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1)),
      };
    });
});

const withRecipeCount = computed(() => costs.value.filter((c) => c.hasRecipe).length);
const completeCount = computed(() => costs.value.filter((c) => c.hasRecipe && !c.missing.length).length);
const noRecipeCount = computed(() => costs.value.filter((c) => !c.hasRecipe).length);
const noPriceCount = computed(
  () => (suppliesResult.value?.supplies ?? []).filter((s) => s.active && s.unitCostCents == null).length
);

// "N insumos sin precio": abre «Stock» con el filtro puesto.
const activeView = useInventoryView();
const onlyNoPrice = useState("lq-supplies-no-price", () => false);
function showNoPrice() {
  onlyNoPrice.value = true;
  activeView.value = "stock";
}

const search = ref("");
const sort = ref<"carta" | "pct" | "margin">("carta");

function costText(c: ProductCost) {
  if (c.costCents == null) return "—";
  // Con personalizaciones o partes a elegir: de la mas barata a la mas cara.
  if (c.costMinCents != null && Math.round(c.costMinCents) !== Math.round(c.costCents)) {
    return `${formatCop(c.costMinCents)}–${formatCop(c.costCents)}`;
  }
  return formatCop(c.costCents);
}

const groups = computed(() => {
  const q = search.value.trim();
  const visible = costs.value.filter((c) => !q || fuzzyScore(q, c.name) !== null);
  if (sort.value !== "carta") {
    // Sin receta, al final; el resto por % de coste (mayor) o por margen (menor): lo que revisar primero.
    const key = (c: ProductCost) => {
      if (!c.hasRecipe || c.costCents == null) return Number.POSITIVE_INFINITY;
      return sort.value === "pct" ? -(foodCostPct(c.costCents, c.priceCents) ?? 0) : c.priceCents - c.costCents;
    };
    return [{ id: "all", name: "", items: [...visible].sort((a, b) => key(a) - key(b)) }];
  }
  const byCategory = new Map<string, { id: string; name: string; items: ProductCost[] }>();
  for (const c of visible) {
    const group = byCategory.get(c.categoryId) ?? { id: c.categoryId, name: c.categoryName, items: [] };
    group.items.push(c);
    byCategory.set(c.categoryId, group);
  }
  return [...byCategory.values()];
});
</script>

<style scoped>
.intro { font-size: 14px; margin: 0 0 14px; }
.coverage { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; margin-bottom: 14px; font-size: 14.5px; }
.link { border: none; background: none; padding: 0; color: #e0b252; font: inherit; text-decoration: underline; cursor: pointer; }
.toolbar { display: flex; gap: 10px 14px; align-items: center; margin-bottom: 14px; flex-wrap: wrap; }
.search, select {
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
  background: var(--bg);
  color: inherit;
}
.search { flex: 1 1 220px; min-width: 0; }
.field-inline { display: flex; align-items: center; gap: 8px; }
.group h3 { margin: 18px 0 4px; }
.cost-list { list-style: none; padding: 0; margin: 0; }
.cost-row { display: flex; align-items: center; gap: 12px; padding: 10px 4px; border-bottom: 1px solid var(--border); }
.cost-row.unavailable { opacity: 0.6; }
.cost-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.cost-name { font-weight: 600; overflow-wrap: anywhere; }
.tag { font-weight: 400; font-size: 12.5px; margin-left: 4px; }
.cost-figures { display: flex; flex-wrap: wrap; gap: 0 6px; font-size: 14px; }
.negative { color: var(--danger); }
.small { font-size: 13px; }
.missing { font-size: 13px; color: var(--danger); }
.incomplete { color: #e0b252; }
.inline-icon { vertical-align: -2px; color: var(--accent); }
.error { color: var(--danger); }
.prep-hint { margin: 6px 0 0; }
</style>
