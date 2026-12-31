<template>
  <!-- Altas de clientes por dia: una columna por dia; al pasar por un dia, sus cifras. Debajo, la tabla. -->
  <div class="signups">
    <div ref="plotEl" class="plot" @pointerleave="hover = null">
      <svg v-if="width" :width="width" :height="HEIGHT" role="img" :aria-label="`Clientes nuevos por día en los últimos ${days.length} días: ${sum} en total. El detalle está en la tabla.`">
        <g class="grid">
          <g v-for="tick in ticks" :key="tick">
            <line :x1="PAD_LEFT" :x2="width" :y1="y(tick)" :y2="y(tick)" />
            <text :x="PAD_LEFT - 8" :y="y(tick)" dy="0.32em" text-anchor="end">{{ tick }}</text>
          </g>
        </g>
        <rect v-if="hover !== null" class="hover-band" :x="slotX(hover)" :y="PAD_TOP" :width="slotW" :height="HEIGHT - PAD_TOP - PAD_BOTTOM" />
        <template v-for="(d, i) in days" :key="d.date">
          <path v-if="d.count" class="bar" :d="barPath(i, d.count)" />
        </template>
        <g class="x-axis">
          <text v-for="i in xLabels" :key="i" :x="i === days.length - 1 ? width : slotX(i) + slotW / 2" :y="HEIGHT - 6" :text-anchor="i === days.length - 1 ? 'end' : 'middle'">
            {{ i === days.length - 1 ? "Hoy" : format(days[i]!.date, { day: "numeric", month: "short" }) }}
          </text>
        </g>
        <rect v-for="(d, i) in days" :key="`hit-${d.date}`" class="hit" :x="slotX(i)" :y="0" :width="slotW" :height="HEIGHT" @pointerenter="hover = i" @pointerdown="hover = i" />
      </svg>
      <div v-if="hover !== null && days[hover]" class="tooltip" :style="{ left: `${tooltipLeft}px` }" role="status">
        <span class="muted">{{ longDate(days[hover]!.date) }}</span>
        <span><strong>{{ days[hover]!.count }}</strong> {{ days[hover]!.count === 1 ? "alta" : "altas" }}</span>
        <span class="muted">{{ days[hover]!.total }} clientes en total</span>
      </div>
    </div>
    <details>
      <summary>Ver tabla</summary>
      <table>
        <thead><tr><th scope="col">Día</th><th scope="col">Altas</th><th scope="col">Total</th></tr></thead>
        <tbody>
          <tr v-for="d in [...days].reverse()" :key="d.date"><th scope="row">{{ longDate(d.date) }}</th><td>{{ d.count }}</td><td>{{ d.total }}</td></tr>
        </tbody>
      </table>
    </details>
  </div>
</template>

<script setup lang="ts">
const props = defineProps<{ days: { date: string; count: number; total: number }[] }>();

const HEIGHT = 170;
const PAD_LEFT = 32;
const PAD_TOP = 10;
const PAD_BOTTOM = 24;

const plotEl = ref<HTMLElement | null>(null);
const width = ref(0);
let observer: ResizeObserver | null = null;
onMounted(() => {
  observer = new ResizeObserver(([entry]) => (width.value = Math.floor(entry!.contentRect.width)));
  if (plotEl.value) observer.observe(plotEl.value);
});
onBeforeUnmount(() => observer?.disconnect());

const sum = computed(() => props.days.reduce((n, d) => n + d.count, 0));
const slotW = computed(() => (width.value - PAD_LEFT) / Math.max(1, props.days.length));
const slotX = (i: number) => PAD_LEFT + i * slotW.value;

// Escala en enteros: no hay medias altas.
const step = computed(() => {
  const raw = Math.max(1, ...props.days.map((d) => d.count)) / 3;
  const pow = 10 ** Math.max(0, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((n) => n * pow).find((n) => n >= raw) ?? 10 * pow;
});
const top = computed(() => Math.ceil(Math.max(1, ...props.days.map((d) => d.count)) / step.value) * step.value);
const ticks = computed(() => Array.from({ length: top.value / step.value + 1 }, (_, i) => i * step.value));
const y = (v: number) => PAD_TOP + ((top.value - v) / top.value) * (HEIGHT - PAD_TOP - PAD_BOTTOM);

function barPath(i: number, value: number) {
  const w = Math.max(2, Math.min(24, slotW.value * 0.62));
  const x = slotX(i) + (slotW.value - w) / 2;
  const y0 = y(0);
  const y1 = y(value);
  const r = Math.min(4, w / 2, y0 - y1);
  return `M${x},${y0} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + r} V${y0} Z`;
}
// Una fecha por semana contando desde hoy hacia atras.
const xLabels = computed(() => {
  const out: number[] = [];
  for (let i = props.days.length - 1; i >= 0; i -= 7) out.unshift(i);
  return out;
});

const hover = ref<number | null>(null);
const tooltipLeft = computed(() => (hover.value === null ? 0 : Math.min(Math.max(slotX(hover.value) + slotW.value / 2, 80), width.value - 80)));

function format(date: string, options: Intl.DateTimeFormatOptions) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("es-CO", { timeZone: "UTC", ...options }).replace(" de ", " ").replace(".", "");
}
const longDate = (date: string) => format(date, { weekday: "short", day: "numeric", month: "short" });
</script>

<style scoped>
.signups { --series: #2ba099; min-width: 0; }
.plot { position: relative; min-height: 170px; touch-action: pan-y; }
svg { display: block; overflow: visible; }
.grid line { stroke: var(--border-strong); shape-rendering: crispEdges; }
.grid text, .x-axis text { fill: var(--text-muted); font-size: 11px; font-variant-numeric: tabular-nums; }
.bar { fill: var(--series); }
.hover-band { fill: var(--text); opacity: 0.06; }
.hit { fill: transparent; }
.tooltip { position: absolute; top: 0; transform: translateX(-50%); display: flex; flex-direction: column; gap: 2px; min-width: 150px; padding: 8px 10px; border: 1px solid var(--border-strong); border-radius: 8px; background: var(--surface-alt); font-size: 13px; white-space: nowrap; pointer-events: none; z-index: 2; }
summary { cursor: pointer; font-size: 13px; color: var(--accent); }
table { width: 100%; margin-top: 8px; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
th, td { padding: 4px 6px; border-bottom: 1px solid var(--border); text-align: right; font-weight: 400; }
th:first-child { text-align: left; }
thead th { color: var(--text-muted); }
</style>
