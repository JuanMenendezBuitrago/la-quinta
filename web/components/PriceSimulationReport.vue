<template>
  <!-- Simulacion: lo vendido a los precios de cada tarifa, frente a lo que se cobro -->
  <section class="card simulation">
    <header class="sim-head">
      <div>
        <h3>Lo vendido con cada tarifa</h3>
        <p class="muted">
          <template v-if="sim">
            <template v-if="dateRange">{{ dateRange }} · </template>{{ sim.orders }} {{ sim.orders === 1 ? "pedido entregado" : "pedidos entregados" }} · {{ sim.units }}
            {{ sim.units === 1 ? "producto" : "productos" }}<template v-if="sim.orders"> ({{ formatNumber(sim.units / sim.orders) }} por pedido)</template>
            · {{ sim.salesDays }} {{ sim.salesDays === 1 ? "día con ventas" : "días con ventas" }}
            <template v-if="sim.offerDiscountCents"> · las ofertas rebajaron {{ formatPrice(sim.offerDiscountCents) }}</template>
          </template>
          <template v-else-if="error">No se pudo calcular.</template>
          <template v-else>Calculando…</template>
        </p>
      </div>
      <div class="controls">
        <label class="field">
          <span class="muted">Periodo</span>
          <select v-model.number="days">
            <option :value="0">Desde el principio</option>
            <option :value="365">Último año</option>
            <option :value="90">Últimos 90 días</option>
            <option :value="30">Últimos 30 días</option>
            <option :value="7">Últimos 7 días</option>
          </select>
        </label>
        <label class="field">
          <span class="muted">Simular subida</span>
          <span class="pct-input">
            <input
              v-model.lazy="percentInput"
              type="number"
              min="-50"
              max="100"
              step="0.5"
              inputmode="decimal"
              aria-label="Subida a simular, en %"
            />
            <span class="muted" aria-hidden="true">%</span>
          </span>
        </label>
        <template v-if="sim">
          <label class="field">
            <span class="muted">Comparar</span>
            <select v-model="baseId">
              <option v-for="o in choices" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
          </label>
          <button type="button" class="swap" aria-label="Intercambiar las dos tarifas" title="Intercambiar" @click="swap">
            <ArrowLeftRight :size="16" :stroke-width="2" aria-hidden="true" />
          </button>
          <label class="field">
            <span class="muted">con</span>
            <select v-model="targetId">
              <option v-for="o in choices" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
          </label>
        </template>
      </div>
    </header>

    <!-- KPI: la primera eleccion y, debajo, la segunda -->
    <div v-if="sim && sim.orders && base && target" class="kpis">
      <div v-for="k in kpis" :key="k.label" class="kpi">
        <span class="kpi-label muted">{{ k.label }}</span>
        <strong class="kpi-value tabular-nums" :title="base.name">{{ formatPrice(k.base) }}</strong>
        <span v-if="base.id !== target.id" class="kpi-compare tabular-nums" :title="`Con ${target.name}`">
          <span class="muted" aria-hidden="true">→</span><span class="visually-hidden">Con {{ target.name }}:</span> {{ formatPrice(k.target) }}
          <span v-if="k.pct" :class="diffClass(k.target - k.base)">{{ pctLabel(k.target, k.base) }}</span>
        </span>
      </div>
    </div>

    <div v-if="sim && base" class="table" role="table" aria-label="Ingresos con cada tarifa">
      <div class="tr th" role="row">
        <span role="columnheader">Tarifa</span>
        <span role="columnheader" class="num">Ingresos</span>
        <span role="columnheader" class="num">Frente a {{ base.name }}</span>
      </div>
      <div v-for="o in choices" :key="o.id" class="tr" :class="{ picked: o.id === base.id || o.id === target?.id }" role="row">
        <span role="cell">
          <strong>{{ o.name }}</strong>
          <span class="muted sub">{{ o.label }}</span>
        </span>
        <span role="cell" class="num tabular-nums"><span class="cell-label">Ingresos</span>{{ formatPrice(o.totalCents) }}</span>
        <span role="cell" class="num tabular-nums">
          <span class="cell-label">Frente a {{ base.name }}</span>
          <span v-if="o.id === base.id" class="muted">Base</span>
          <span v-else :class="diffClass(o.totalCents - base.totalCents)">{{ diffLabel(o.totalCents, base.totalCents) }}</span>
        </span>
      </div>
    </div>

    <details v-if="sim && sim.categories.length && base && target" class="by-cat">
      <summary>Por categoría</summary>
      <div class="cat-scroll">
        <table class="cat-table tabular-nums">
          <thead>
            <tr>
              <th>Categoría</th>
              <th class="num">{{ base.name }}</th>
              <th v-if="target.id !== base.id" class="num">{{ target.name }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in sim.categories" :key="c.categoryId">
              <td>{{ c.categoryName }} <span class="muted">· {{ c.units }}</span></td>
              <td class="num">{{ formatPrice(base.categoryTotal(c)) }}</td>
              <td v-if="target.id !== base.id" class="num">
                {{ formatPrice(target.categoryTotal(c)) }}
                <span class="sub" :class="diffClass(target.categoryTotal(c) - base.categoryTotal(c))">
                  {{ diffLabel(target.categoryTotal(c), base.categoryTotal(c)) }}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>

    <p v-if="sim" class="muted note">
      Cada producto al precio de la tarifa, con sus suplementos y sin ofertas. Lo que la tarifa no tiene va al precio actual de la carta.
      Solo productos: sin empaque, canjes ni descuentos del pedido.
      <template v-if="sim.unpricedUnits">
        {{ sim.unpricedUnits }} {{ sim.unpricedUnits === 1 ? "unidad es de un producto" : "unidades son de productos" }} que ya no
        {{ sim.unpricedUnits === 1 ? "está" : "están" }} en la carta: si la tarifa no lo tiene, cuenta al precio cobrado.
      </template>
    </p>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { ArrowLeftRight } from "lucide-vue-next";

interface SimList {
  priceListId: string;
  name: string;
  status: "APLICADA" | "PROGRAMADA" | "BORRADOR" | "SIMULADA";
  effectiveAt: string | null;
  current: boolean;
  totalCents: number;
}
interface SimCategory {
  categoryId: string;
  categoryName: string;
  units: number;
  chargedCents: number;
  totals: number[];
}
interface Simulation {
  days: number;
  orders: number;
  units: number;
  chargedCents: number;
  offerDiscountCents: number;
  salesDays: number;
  firstSaleAt: string | null;
  lastSaleAt: string | null;
  unpricedUnits: number;
  priceLists: SimList[];
  categories: SimCategory[];
}

const SIMULATION_QUERY = gql`
  query PriceSimulation($days: Int!, $percent: Float) {
    priceSimulation(days: $days, percent: $percent, roundTo: 500) {
      days orders units chargedCents offerDiscountCents salesDays firstSaleAt lastSaleAt unpricedUnits
      priceLists { priceListId name status effectiveAt current totalCents }
      categories { categoryId categoryName units chargedCents totals }
    }
  }
`;

const days = ref(0);
// Subida hipotetica sobre la carta actual (redondeo hacia arriba a 500, como en «Subida»). Vacio: sin ella.
const percentInput = ref<string | number>(8);
const percent = computed(() => {
  const n = Number(percentInput.value);
  return percentInput.value === "" || !Number.isFinite(n) || n < -50 || n > 100 ? null : n;
});
const { result, error } = useQuery<{ priceSimulation: Simulation }>(SIMULATION_QUERY, () => ({ days: days.value, percent: percent.value }), {
  fetchPolicy: "cache-and-network",
});
const sim = computed(() => result.value?.priceSimulation ?? null);

// Lo que se puede comparar: lo cobrado de verdad y cada tarifa, el borrador de «Subida» y la subida
// simulada. Cada una sabe su total y el de cada categoria.
interface Choice {
  id: string;
  name: string;
  label: string;
  totalCents: number;
  categoryTotal: (c: SimCategory) => number;
}
const CHARGED = "cobrado";
const choices = computed<Choice[]>(() => {
  const s = sim.value;
  if (!s) return [];
  return [
    { id: CHARGED, name: "Lo cobrado", label: "Precios cobrados de verdad, con ofertas", totalCents: s.chargedCents, categoryTotal: (c) => c.chargedCents },
    ...s.priceLists.map((l, idx) => ({
      id: l.priceListId,
      name: l.name,
      label: listLabel(l),
      totalCents: l.totalCents,
      categoryTotal: (c: SimCategory) => c.totals[idx] ?? 0,
    })),
  ];
});

// Por defecto: la tarifa vigente frente a la programada, el borrador, la simulada u otra tarifa.
const baseId = ref("");
const targetId = ref("");
const base = computed(() => {
  const s = sim.value;
  const all = choices.value;
  return all.find((o) => o.id === baseId.value) ?? all.find((o) => o.id === s?.priceLists.find((l) => l.current)?.priceListId) ?? all[0] ?? null;
});
const target = computed(() => {
  const s = sim.value;
  const all = choices.value;
  const picked = all.find((o) => o.id === targetId.value);
  if (picked) return picked;
  const lists = s?.priceLists ?? [];
  const pick =
    lists.find((l) => l.status === "PROGRAMADA") ??
    lists.find((l) => l.status === "BORRADOR") ??
    lists.find((l) => l.status === "SIMULADA") ??
    lists.find((l) => l.priceListId !== base.value?.id);
  return all.find((o) => o.id === pick?.priceListId) ?? all.find((o) => o.id !== base.value?.id) ?? null;
});
watch([base, target], ([b, t]) => {
  if (b && baseId.value !== b.id) baseId.value = b.id;
  if (t && targetId.value !== t.id) targetId.value = t.id;
});
function swap() {
  const b = baseId.value;
  baseId.value = targetId.value;
  targetId.value = b;
}

const kpis = computed(() => {
  const s = sim.value;
  if (!s || !s.orders || !base.value || !target.value) return [];
  const per = (n: number) => ({
    total: n,
    ticket: n / s.orders,
    unit: s.units ? n / s.units : 0,
    day: s.salesDays ? n / s.salesDays : 0,
  });
  const a = per(base.value.totalCents);
  const b = per(target.value.totalCents);
  return [
    // Los demas cambian en el mismo % que los ingresos: solo se muestra una vez.
    { label: "Ingresos", base: a.total, target: b.total, pct: true },
    { label: "Ticket medio", base: a.ticket, target: b.ticket },
    { label: "Precio medio por ud.", base: a.unit, target: b.unit },
    { label: "Ingreso medio al día", base: a.day, target: b.day },
  ];
});

function listLabel(l: SimList) {
  if (l.status === "BORRADOR") return "Borrador de «Subida» · sin programar";
  if (l.status === "SIMULADA") return "Simulación sobre la carta actual · redondeo hacia arriba a $ 500";
  if (!l.effectiveAt) return "";
  const date = new Date(l.effectiveAt).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
  if (l.current) return `Vigente · desde el ${date}`;
  return l.status === "PROGRAMADA" ? `Programada · el ${date}` : `Anterior · desde el ${date}`;
}
function diffLabel(total: number, charged: number) {
  const diff = total - charged;
  if (!diff) return "Igual";
  const sign = diff > 0 ? "+" : "−";
  const pct = charged ? ` (${sign}${Math.abs((diff / charged) * 100).toLocaleString("es-CO", { maximumFractionDigits: 1 })} %)` : "";
  return `${sign}${formatPrice(Math.abs(diff))}${pct}`;
}
// "Del 21 nov al 12 dic de 2026" (el año solo una vez si coincide); fechas en hora de la tienda.
const tz = useRuntimeConfig().public.storeTimeZone as string;
const dateRange = computed(() => {
  const s = sim.value;
  if (!s?.firstSaleAt || !s.lastSaleAt) return "";
  const from = new Date(s.firstSaleAt);
  const to = new Date(s.lastSaleAt);
  const year = (d: Date) => d.toLocaleDateString("es-CO", { timeZone: tz, year: "numeric" });
  const day = (d: Date, withYear: boolean) =>
    d.toLocaleDateString("es-CO", { timeZone: tz, day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
  const sameYear = year(from) === year(to);
  if (day(from, true) === day(to, true)) return `El ${day(to, true)}`;
  return `Del ${day(from, !sameYear)} al ${day(to, true)}`;
});
function pctLabel(value: number, base: number) {
  if (!base || Math.round(value) === Math.round(base)) return "igual";
  const pct = ((value - base) / base) * 100;
  return `${pct > 0 ? "+" : "−"}${formatNumber(Math.abs(pct))} %`;
}
function formatNumber(n: number) {
  return n.toLocaleString("es-CO", { maximumFractionDigits: 1 });
}
const diffClass = (diff: number) => (diff > 0 ? "up" : diff < 0 ? "down" : "muted");
function formatPrice(cents: number) {
  return Math.round(cents).toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
.simulation { padding: 0; overflow: hidden; }
.sim-head { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 8px 16px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
.sim-head h3 { font-size: 16px; }
.sim-head p { margin: 2px 0 0; font-size: 13px; }
.controls { display: flex; flex-wrap: wrap; gap: 10px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.field select { width: auto; }
.pct-input { display: inline-flex; align-items: center; gap: 6px; }
.pct-input input { width: 80px; }
.swap {
  align-self: flex-end;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 40px;
  padding: 0 8px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: none;
  color: var(--text);
  cursor: pointer;
}
.swap:hover { border-color: var(--accent); color: var(--accent); }
.tr.picked { background: var(--accent-soft); }
.kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-bottom: 1px solid var(--border); }
.kpi { display: flex; flex-direction: column; gap: 2px; padding: 12px 16px; min-width: 0; }
.kpi + .kpi { border-left: 1px solid var(--border); }
.kpi-label { font-size: 12px; }
.kpi-value { font-size: 22px; line-height: 1.2; }
.kpi-compare { font-size: 13px; }
.kpi-compare > span:last-child { white-space: nowrap; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.tr {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1fr) minmax(0, 1.3fr);
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
}
.th { font-size: 11.5px; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: var(--text-muted); }
.num { text-align: right; }
.sub { display: block; font-size: 12px; }
.cell-label { display: none; }
.up { color: var(--accent); }
.down { color: var(--danger); }
.pad { padding: 10px 16px; margin: 0; }
.by-cat { padding: 10px 16px; border-bottom: 1px solid var(--border); font-size: 14px; }
.by-cat summary { cursor: pointer; font-weight: 600; }
.cat-scroll { overflow-x: auto; margin-top: 8px; }
.cat-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.cat-table th { font-size: 11.5px; font-weight: 700; color: var(--text-muted); text-align: left; padding: 4px 8px; white-space: nowrap; }
.cat-table td { padding: 5px 8px; border-top: 1px solid var(--border); vertical-align: top; white-space: nowrap; }
.cat-table .num { text-align: right; }
.note { margin: 0; padding: 10px 16px; font-size: 12.5px; }

@media (max-width: 760px) {
  .kpis { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .kpi:nth-child(3) { border-left: none; }
  .kpi:nth-child(n + 3) { border-top: 1px solid var(--border); }
  .th { display: none; }
  .tr { grid-template-columns: 1fr 1fr; align-items: start; row-gap: 6px; }
  .tr > :first-child { grid-column: 1 / -1; }
  .num { text-align: left; }
  .cat-table .num { text-align: right; }
  .cell-label { display: block; font-size: 11px; color: var(--text-muted); }
}
</style>
