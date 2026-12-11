<template>
  <!-- Ingenieria de carta: que se vende y que deja cada producto, por categoria, y que hacer con el -->
  <div class="engineering">
    <div class="eng-head">
      <label class="field period">
        <span class="muted">Periodo</span>
        <select v-model.number="days">
          <option :value="7">Últimos 7 días</option>
          <option :value="30">Últimos 30 días</option>
          <option :value="90">Últimos 90 días</option>
          <option :value="365">Último año</option>
        </select>
      </label>
      <div class="class-filter" role="group" aria-label="Filtrar por grupo">
        <button
          v-for="c in CLASS_ORDER"
          :key="c"
          type="button"
          class="class-chip"
          :class="[CLASSES[c].tone, { active: filter === c }]"
          :aria-pressed="filter === c"
          @click="filter = filter === c ? null : c"
        >
          <component :is="CLASSES[c].icon" :size="14" :stroke-width="2" aria-hidden="true" />
          {{ CLASSES[c].label }} <span class="count">{{ counts[c] }}</span>
        </button>
      </div>
    </div>

    <details class="card how">
      <summary>Cómo se lee</summary>
      <p>
        Cada producto se compara con los de <strong>su categoría</strong> por dos cosas: lo que se vende (pedidos entregados del
        periodo) y lo que deja cada unidad (precio medio cobrado menos el coste de su receta en Inventario).
      </p>
      <ul>
        <li v-for="c in CLASS_ORDER" :key="c">
          <strong>{{ CLASSES[c].label }}</strong> ({{ CLASSES[c].rule }}): {{ CLASSES[c].action }}
        </li>
      </ul>
      <p class="muted">
        Se vende mucho: al menos el 70 % de lo que tocaría si todos los de la categoría se vendieran igual. Deja mucho: su margen por
        unidad llega a la media de la categoría. Los descuentos de todo el pedido no se reparten entre los productos.
        La <Star :size="12" :stroke-width="2" aria-hidden="true" class="inline-icon" /> destaca el producto en la carta: sale el primero de
        su categoría con la etiqueta «Recomendado».
      </p>
    </details>

    <!-- Sin precios de insumos no hay margen fiable: es lo primero que hay que completar -->
    <div v-if="missingSupplies.length" class="card cost-warning" role="status">
      <Info :size="18" :stroke-width="2" aria-hidden="true" />
      <p>
        <strong>{{ missingCount }} {{ missingCount === 1 ? "producto no se puede clasificar" : "productos no se pueden clasificar" }}</strong>
        porque a {{ missingSupplies.length === 1 ? "este insumo de sus recetas le falta" : "estos insumos de sus recetas les falta" }} el precio:
        {{ missingSupplies.slice(0, 8).join(", ") }}<template v-if="missingSupplies.length > 8"> y {{ missingSupplies.length - 8 }} más</template>.
        Ponles precio en <NuxtLink :to="{ query: { s: 'inventario' } }">Inventario</NuxtLink> para ver lo que deja cada producto.
      </p>
    </div>

    <p v-if="error" class="error">No se pudo cargar el informe.</p>
    <p v-else-if="loading && !report" class="muted">Calculando…</p>

    <section v-for="cat in shownCategories" :key="cat.categoryId" class="card eng-cat">
      <header class="cat-head">
        <h3>{{ cat.categoryName }}</h3>
        <span class="muted">
          {{ cat.totalUnits }} {{ cat.totalUnits === 1 ? "vendido" : "vendidos" }}
          · se vende mucho desde {{ formatUnits(cat.popularityThreshold) }}
          <template v-if="cat.marginThresholdCents != null"> · deja mucho desde {{ formatPrice(cat.marginThresholdCents) }}</template>
        </span>
      </header>
      <div class="table" role="table" :aria-label="`Ingeniería de carta: ${cat.categoryName}`">
        <div class="tr th" role="row">
          <span role="columnheader">Producto</span>
          <span role="columnheader" class="num">Vendidos</span>
          <span role="columnheader" class="num">Margen / ud.</span>
          <span role="columnheader" class="num">Margen total</span>
          <span role="columnheader">Qué hacer</span>
        </div>
        <div v-for="item in cat.shownItems" :key="item.menuItemId" class="tr" role="row">
          <span role="cell" class="product">
            <button
              type="button"
              class="star"
              :class="{ active: item.featured }"
              :aria-pressed="item.featured"
              :aria-label="item.featured ? `Dejar de destacar ${item.name}` : `Destacar ${item.name} en la carta`"
              :title="item.featured ? 'Destacado en la carta' : 'Destacar en la carta'"
              :disabled="featuringId === item.menuItemId || !item.available"
              @click="toggleFeatured(item)"
            >
              <Star :size="16" :stroke-width="2" aria-hidden="true" />
            </button>
            <span>
              <strong>{{ item.name }}</strong>
              <span v-if="!item.available" class="muted sub"> · no está en la carta</span>
            </span>
          </span>
          <span role="cell" class="num tabular-nums">
            <span class="cell-label">Vendidos</span>
            <span :class="{ low: !item.popular }">{{ item.units }}</span>
            <span class="muted sub">{{ formatPct(item.sharePct) }}</span>
          </span>
          <span role="cell" class="num tabular-nums">
            <span class="cell-label">Margen / ud.</span>
            <template v-if="item.marginCents != null">
              {{ formatPrice(item.marginCents) }}
              <span class="muted sub">{{ item.marginPct != null ? formatPct(item.marginPct) : "" }}</span>
            </template>
            <span v-else class="muted">—</span>
          </span>
          <span role="cell" class="num tabular-nums">
            <span class="cell-label">Margen total</span>
            <template v-if="item.totalMarginCents != null">{{ formatPrice(item.totalMarginCents) }}</template>
            <span v-else class="muted">—</span>
          </span>
          <span role="cell" class="advice">
            <span class="badge" :class="CLASSES[item.class].tone">
              <component :is="CLASSES[item.class].icon" :size="13" :stroke-width="2" aria-hidden="true" />
              {{ CLASSES[item.class].label }}
            </span>
            <span class="muted sub">{{ adviceFor(item) }}</span>
          </span>
        </div>
      </div>
    </section>
    <p v-if="report && !shownCategories.length" class="muted">Ningún producto en este grupo.</p>
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Dog, Info, Puzzle, Star, Tractor } from "lucide-vue-next";

type EngineeringClass = "ESTRELLA" | "CABALLO" | "ROMPECABEZAS" | "PERRO" | "SIN_COSTE";
interface EngineeringItem {
  menuItemId: string;
  name: string;
  featured: boolean;
  available: boolean;
  units: number;
  sharePct: number;
  popular: boolean;
  avgPriceCents: number;
  costCents: number | null;
  costIssue: "SIN_RECETA" | "FALTAN_PRECIOS" | null;
  missingSupplies: string[];
  marginCents: number | null;
  marginPct: number | null;
  totalMarginCents: number | null;
  class: EngineeringClass;
}
interface EngineeringCategory {
  categoryId: string;
  categoryName: string;
  totalUnits: number;
  popularityThreshold: number;
  marginThresholdCents: number | null;
  items: EngineeringItem[];
}

const CLASSES: Record<EngineeringClass, { label: string; rule: string; action: string; icon: unknown; tone: string }> = {
  ESTRELLA: {
    label: "Estrella",
    rule: "se vende mucho y deja mucho",
    action: "Mantenlo como está y destácalo.",
    icon: Star,
    tone: "star-tone",
  },
  CABALLO: {
    label: "Caballo de batalla",
    rule: "se vende mucho y deja poco",
    action: "Sube un poco el precio o abarata la receta.",
    icon: Tractor,
    tone: "horse-tone",
  },
  ROMPECABEZAS: {
    label: "Rompecabezas",
    rule: "deja mucho y se vende poco",
    action: "Dale visibilidad: destácalo, mejor foto o descripción.",
    icon: Puzzle,
    tone: "puzzle-tone",
  },
  PERRO: {
    label: "Perro",
    rule: "se vende poco y deja poco",
    action: "Replantéalo o quítalo de la carta.",
    icon: Dog,
    tone: "dog-tone",
  },
  SIN_COSTE: {
    label: "Sin coste",
    rule: "sin receta, o con insumos sin precio",
    action: "Completa su receta en Inventario para saber lo que deja.",
    icon: Info,
    tone: "none-tone",
  },
};
const CLASS_ORDER: EngineeringClass[] = ["ESTRELLA", "CABALLO", "ROMPECABEZAS", "PERRO", "SIN_COSTE"];

const ENGINEERING_QUERY = gql`
  query MenuEngineering($days: Int!) {
    menuEngineering(days: $days) {
      days
      categories {
        categoryId
        categoryName
        totalUnits
        popularityThreshold
        marginThresholdCents
        items {
          menuItemId name featured available units sharePct popular avgPriceCents costCents costIssue missingSupplies
          marginCents marginPct totalMarginCents class
        }
      }
    }
  }
`;
const SET_FEATURED = gql`
  mutation SetMenuItemFeatured($id: ID!, $featured: Boolean!) {
    setMenuItemFeatured(id: $id, featured: $featured) { id featured }
  }
`;

const days = ref(30);
const filter = ref<EngineeringClass | null>(null);
const { result, loading, error, refetch } = useQuery<{ menuEngineering: { days: number; categories: EngineeringCategory[] } }>(
  ENGINEERING_QUERY,
  () => ({ days: days.value }),
  { fetchPolicy: "cache-and-network" }
);
const report = computed(() => result.value?.menuEngineering ?? null);

const counts = computed(() => {
  const c = Object.fromEntries(CLASS_ORDER.map((k) => [k, 0])) as Record<EngineeringClass, number>;
  for (const cat of report.value?.categories ?? []) for (const i of cat.items) c[i.class]++;
  return c;
});
const shownCategories = computed(() =>
  (report.value?.categories ?? [])
    .map((cat) => ({ ...cat, shownItems: filter.value ? cat.items.filter((i) => i.class === filter.value) : cat.items }))
    .filter((cat) => cat.shownItems.length)
);

// Insumos sin precio de todas las recetas (sin repetir) y cuantos productos se quedan sin clasificar.
const missingSupplies = computed(() => {
  const all = (report.value?.categories ?? []).flatMap((c) => c.items.flatMap((i) => i.missingSupplies));
  return [...new Set(all)].sort((a, b) => a.localeCompare(b, "es"));
});
const missingCount = computed(
  () => (report.value?.categories ?? []).flatMap((c) => c.items).filter((i) => i.costIssue === "FALTAN_PRECIOS").length
);
function adviceFor(item: EngineeringItem) {
  if (item.costIssue === "SIN_RECETA") return "Añade su receta en Inventario para saber lo que deja.";
  if (item.costIssue === "FALTAN_PRECIOS") return `Falta el precio de: ${item.missingSupplies.join(", ")}.`;
  return CLASSES[item.class].action;
}

const featuringId = ref("");
async function toggleFeatured(item: EngineeringItem) {
  featuringId.value = item.menuItemId;
  try {
    await useMutation(SET_FEATURED).mutate({ id: item.menuItemId, featured: !item.featured });
    await refetch();
  } finally {
    featuringId.value = "";
  }
}

function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
function formatPct(n: number) {
  return `${n.toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`;
}
function formatUnits(n: number) {
  const rounded = Math.ceil(n);
  return `${rounded} ${rounded === 1 ? "unidad" : "unidades"}`;
}
</script>

<style scoped>
.engineering { display: flex; flex-direction: column; gap: 14px; }
.eng-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 10px 16px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.period select { width: auto; }
.class-filter { display: flex; flex-wrap: wrap; gap: 6px; }
.class-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 11px;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.class-chip .count { font-weight: 700; }
.class-chip.active { background: var(--accent-soft); border-color: var(--accent); color: var(--on-accent-soft); }

.cost-warning { display: flex; align-items: flex-start; gap: 10px; border-color: var(--color5); font-size: 14px; }
.cost-warning svg { flex: none; margin-top: 2px; color: var(--color5); }
.cost-warning p { margin: 0; }
.how { padding: 10px 16px; font-size: 14px; }
.how summary { cursor: pointer; font-weight: 600; }
.how p, .how ul { margin: 8px 0 0; }
.how ul { padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
.inline-icon { vertical-align: -2px; }

.eng-cat { padding: 0; overflow: hidden; }
.cat-head { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 4px 12px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
.cat-head h3 { font-size: 16px; }
.cat-head .muted { font-size: 13px; }

.tr {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 0.8fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 2.2fr);
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
}
.tr:last-child { border-bottom: none; }
.th { font-size: 11.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); }
.num { text-align: right; }
.sub { display: block; font-size: 12px; }
.product { display: flex; align-items: center; gap: 8px; min-width: 0; }
.low { color: var(--text-muted); }
.cell-label { display: none; }
.advice { display: flex; flex-direction: column; align-items: flex-start; gap: 3px; }

.star {
  flex: none;
  display: inline-flex;
  padding: 4px;
  border: none;
  border-radius: 6px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.star:hover:not(:disabled) { color: var(--accent); }
.star.active { color: var(--accent); }
.star.active svg { fill: currentColor; }
.star:disabled { opacity: 0.4; cursor: default; }

.badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px;
  border-radius: 999px;
  border: 1px solid currentColor;
  font-size: 12px;
  font-weight: 700;
}
.star-tone { color: var(--accent); }
.horse-tone { color: var(--color5); }
.puzzle-tone { color: var(--color4); }
.dog-tone { color: var(--danger); }
.none-tone { color: var(--text-muted); }
.class-chip.star-tone, .class-chip.horse-tone, .class-chip.puzzle-tone, .class-chip.dog-tone, .class-chip.none-tone { color: var(--text); }
.class-chip > svg { color: inherit; }
.class-chip.star-tone > svg { color: var(--accent); }
.class-chip.horse-tone > svg { color: var(--color5); }
.class-chip.puzzle-tone > svg { color: var(--color4); }
.class-chip.dog-tone > svg { color: var(--danger); }

@media (max-width: 760px) {
  .th { display: none; }
  .tr { grid-template-columns: 1fr 1fr 1fr; align-items: start; row-gap: 6px; }
  .product, .advice { grid-column: 1 / -1; }
  .num { text-align: left; }
  .cell-label { display: block; font-size: 11px; color: var(--text-muted); }
}
</style>
