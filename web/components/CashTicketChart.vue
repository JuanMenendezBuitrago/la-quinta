<template>
  <!-- Ticket medio por dia de los ultimos 30 dias (ingresos del dia / pedidos del dia), con la media
       del periodo como referencia. Los dias sin pedidos (cerrado) no tienen ticket: la linea los salta. -->
  <section class="card ticket" aria-labelledby="ticket-title">
    <h2 id="ticket-title" class="ticket-title">Ticket medio</h2>

    <dl class="kpis">
      <div class="kpi">
        <dt>Últimos {{ DAYS }} días</dt>
        <dd>{{ periodAvg === null ? "—" : formatPrice(periodAvg) }}</dd>
      </div>
      <div class="kpi">
        <dt>Últimos 7 días</dt>
        <dd>
          {{ lastWeek === null ? "—" : formatPrice(lastWeek) }}
          <span v-if="weekChange !== null" class="kpi-sub">
            {{ weekChange >= 0 ? "+" : "−" }}{{ Math.abs(weekChange).toLocaleString("es-CO", { maximumFractionDigits: 1 }) }} % frente a los 7 anteriores
          </span>
        </dd>
      </div>
    </dl>

    <div ref="plotEl" class="plot" :class="{ loading: loading && days.length }" @pointerleave="hover = null">
      <p v-if="!points.some((p) => p !== null)" class="muted">{{ loading ? "Cargando…" : "Sin pedidos en estos días." }}</p>
      <svg
        v-else-if="width"
        :width="width"
        :height="HEIGHT"
        role="img"
        :aria-label="`Ticket medio por día de los últimos ${DAYS} días. Media del periodo ${periodAvg === null ? 'sin datos' : formatPrice(periodAvg)}. El detalle está en la tabla.`"
      >
        <g class="grid">
          <g v-for="tick in ticks" :key="tick">
            <line :x1="PAD_LEFT" :x2="width - PAD_RIGHT" :y1="y(tick)" :y2="y(tick)" />
            <text :x="PAD_LEFT - 8" :y="y(tick)" dy="0.32em" text-anchor="end">{{ compact(tick) }}</text>
          </g>
        </g>
        <!-- Media del periodo (su importe, en la primera cifra de arriba), etiquetada a la derecha -->
        <g v-if="periodAvg !== null" class="avg">
          <line :x1="PAD_LEFT" :x2="width - PAD_RIGHT" :y1="y(periodAvg)" :y2="y(periodAvg)" />
          <text :x="width - PAD_RIGHT + 6" :y="y(periodAvg)" dy="0.32em">media</text>
        </g>
        <line v-if="hover !== null" class="crosshair" :x1="cx(hover)" :x2="cx(hover)" :y1="PAD_TOP" :y2="HEIGHT - PAD_BOTTOM" />
        <path class="line" :d="linePath" />
        <circle v-if="hover !== null && points[hover] !== null" class="dot dot--hover" :cx="cx(hover)" :cy="y(points[hover]!)" r="5" />
        <g class="x-axis">
          <text
            v-for="i in xLabels"
            :key="i"
            :x="cx(i)"
            :y="HEIGHT - 6"
            :text-anchor="i === days.length - 1 ? 'end' : 'middle'"
          >
            {{ i === days.length - 1 ? "Hoy" : shortDate(days[i].date) }}
          </text>
        </g>
        <rect
          v-for="(d, i) in days"
          :key="`hit-${d.date}`"
          class="hit"
          :x="PAD_LEFT + i * slotW"
          :y="0"
          :width="slotW"
          :height="HEIGHT"
          @pointerenter="hover = i"
          @pointerdown="hover = i"
        />
      </svg>

      <div v-if="hover !== null && days[hover]" class="tooltip" :style="{ left: `${tooltipLeft}px` }" role="status">
        <span class="tt-date">{{ longDate(days[hover].date) }}</span>
        <span class="tt-row">
          <i class="key" />
          <strong>{{ points[hover] === null ? "Sin pedidos" : formatPrice(points[hover]!) }}</strong>
          <template v-if="points[hover] !== null"> ticket medio</template>
        </span>
        <span v-if="points[hover] !== null" class="tt-row tt-muted">
          {{ days[hover].ordersCount }} {{ days[hover].ordersCount === 1 ? "pedido" : "pedidos" }} · {{ formatPrice(days[hover].incomeCents) }}
        </span>
      </div>
    </div>

    <details class="table-view">
      <summary>Ver tabla</summary>
      <div class="table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Día</th>
              <th scope="col">Ticket medio</th>
              <th scope="col">Pedidos</th>
              <th scope="col">Ingresos</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="i in [...days.keys()].reverse()" :key="days[i].date">
              <th scope="row">{{ longDate(days[i].date) }}</th>
              <td>{{ points[i] === null ? "—" : formatPrice(points[i]!) }}</td>
              <td>{{ days[i].ordersCount }}</td>
              <td>{{ formatPrice(days[i].incomeCents) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </details>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";

interface CashDay {
  date: string;
  incomeCents: number;
  expensesCents: number;
  ordersCount: number;
}

const DAYS = 30;
const HEIGHT = 180;
const PAD_LEFT = 56;
const PAD_RIGHT = 44; // hueco para la etiqueta «media», fuera de los datos
const PAD_TOP = 16;
const PAD_BOTTOM = 24;

// La misma consulta que la grafica de ingresos: Apollo la sirve de la cache.
const STATS = gql`
  query CashDailyStats($days: Int) {
    cashDailyStats(days: $days) { date incomeCents expensesCents ordersCount }
  }
`;
const { result, loading } = useQuery<{ cashDailyStats: CashDay[] }>(STATS, { days: DAYS }, { fetchPolicy: "cache-and-network" });
const days = computed(() => result.value?.cashDailyStats ?? []);

/** Ticket medio de cada dia; null si no hubo pedidos. */
const points = computed(() => days.value.map((d) => (d.ordersCount ? Math.round(d.incomeCents / d.ordersCount) : null)));

function avgOf(list: CashDay[]) {
  const orders = list.reduce((n, d) => n + d.ordersCount, 0);
  return orders ? Math.round(list.reduce((n, d) => n + d.incomeCents, 0) / orders) : null;
}
const periodAvg = computed(() => avgOf(days.value));
const lastWeek = computed(() => avgOf(days.value.slice(-7)));
const prevWeek = computed(() => avgOf(days.value.slice(-14, -7)));
const weekChange = computed(() =>
  lastWeek.value === null || !prevWeek.value ? null : ((lastWeek.value - prevWeek.value) / prevWeek.value) * 100,
);

// ---------- Geometria ----------
const plotEl = ref<HTMLElement | null>(null);
const width = ref(0);
let observer: ResizeObserver | null = null;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => (width.value = Math.floor(entry.contentRect.width)));
  if (plotEl.value) observer.observe(plotEl.value);
});
onBeforeUnmount(() => observer?.disconnect());

const slotW = computed(() => (width.value - PAD_LEFT - PAD_RIGHT) / Math.max(1, days.value.length));
const cx = (i: number) => PAD_LEFT + (i + 0.5) * slotW.value;

function niceStep(range: number) {
  const raw = range / 4;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / pow;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * pow;
}
// Escala desde 0 (no exagera las variaciones) hasta un valor redondo por encima del maximo.
const scale = computed(() => {
  const max = Math.max(0, ...points.value.map((p) => p ?? 0));
  const step = niceStep(max || 1);
  return { top: Math.ceil(max / step) * step || step, step };
});
const ticks = computed(() => {
  const out: number[] = [];
  for (let v = 0; v <= scale.value.top + scale.value.step / 2; v += scale.value.step) out.push(Math.round(v));
  return out;
});
function y(value: number) {
  const h = HEIGHT - PAD_TOP - PAD_BOTTOM;
  return PAD_TOP + ((scale.value.top - value) / scale.value.top) * h;
}

// Une los dias con pedidos: los cerrados (sin ticket) no cortan la linea.
const linePath = computed(() =>
  points.value
    .flatMap((p, i) => (p === null ? [] : [`${cx(i).toFixed(1)},${y(p).toFixed(1)}`]))
    .map((pt, k) => `${k ? "L" : "M"}${pt}`)
    .join(" "),
);

const xLabels = computed(() => {
  const out: number[] = [];
  for (let i = days.value.length - 1; i >= 0; i -= 7) out.push(i);
  return out.reverse();
});

const hover = ref<number | null>(null);
const tooltipLeft = computed(() => {
  if (hover.value === null) return 0;
  const half = 85;
  return Math.min(Math.max(cx(hover.value), half), width.value - half);
});

// ---------- Formatos ----------
function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
function compact(value: number) {
  if (value >= 1_000_000) return `$ ${(value / 1_000_000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} M`;
  if (value >= 1_000) return `$ ${(value / 1_000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} mil`;
  return `$ ${value}`;
}
const dateOf = (key: string) => new Date(`${key}T12:00:00`);
function shortDate(key: string) {
  return dateOf(key).toLocaleDateString("es-CO", { day: "numeric", month: "short" }).replace(" de ", " ").replace(".", "");
}
function longDate(key: string) {
  const text = dateOf(key).toLocaleDateString("es-CO", { weekday: "short", day: "numeric", month: "short" }).replace(" de ", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
</script>

<style scoped>
/* Mismo color que los ingresos en la grafica de al lado (validado para la superficie oscura) */
.ticket {
  --series: #2ba099;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
}
.ticket-title { font-size: 17px; margin: 0; }

.kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 10px 16px; margin: 0; }
.kpi { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.kpi dt { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); }
.kpi dd { margin: 0; font-family: var(--font-futura-text); font-size: 19px; font-weight: 900; line-height: 1.2; white-space: nowrap; }
.kpi-sub { display: block; white-space: normal; font-family: var(--font-sans); font-size: 12px; font-weight: 400; color: var(--text-muted); }

.plot { position: relative; min-height: 60px; touch-action: pan-y; }
.plot.loading svg { opacity: 0.6; }
svg { display: block; overflow: visible; }
.grid line { stroke: var(--border-strong); stroke-width: 1; shape-rendering: crispEdges; }
.grid text, .x-axis text { fill: var(--text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.avg line { stroke: var(--text-muted); stroke-width: 1; stroke-dasharray: 4 4; opacity: 0.8; }
.avg text { fill: var(--text-muted); font-size: 11px; font-variant-numeric: tabular-nums; paint-order: stroke; stroke: var(--surface); stroke-width: 4px; stroke-linejoin: round; }
.line { fill: none; stroke: var(--series); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.dot { fill: var(--series); }
.dot--hover { stroke: var(--surface); stroke-width: 2; }
.crosshair { stroke: var(--text-muted); stroke-width: 1; opacity: 0.5; }
.hit { fill: transparent; cursor: crosshair; }

.tooltip {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 160px;
  padding: 8px 10px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: var(--surface-alt);
  font-size: 13px;
  pointer-events: none;
  white-space: nowrap;
  z-index: 2;
}
.tt-date { font-size: 12px; color: var(--text-muted); }
.tt-row { display: flex; align-items: center; gap: 6px; color: var(--text-muted); }
.tt-row strong { color: var(--text); font-variant-numeric: tabular-nums; }
.tt-muted { font-size: 12px; }
.key { display: inline-block; width: 12px; height: 2px; border-radius: 1px; background: var(--series); }

.table-view summary { cursor: pointer; font-size: 13px; color: var(--accent); }
.table-view table { width: 100%; margin-top: 8px; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
.table-scroll { overflow-x: auto; }
.table-view th, .table-view td { padding: 4px 6px; border-bottom: 1px solid var(--border); text-align: right; white-space: nowrap; }
.table-view th[scope="row"], .table-view thead th:first-child { text-align: left; font-weight: 400; }
.table-view thead th { font-size: 11px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.06em; }
</style>
