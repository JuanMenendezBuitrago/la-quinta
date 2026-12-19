<template>
  <!-- Cierres de caja de un mes en calendario (lunes a domingo). Cada cierre sale en el ultimo dia
       que cubre (un cierre a las 0:00 cuenta para el dia anterior) y los dias que abarca quedan
       sombreados. Un cierre de varios dias (dias que quedaron sin cerrar y se cerraron juntos) se
       reparte: cada dia con lo suyo, y el arqueo (cuadra, falta, sobra) en el ultimo con ventas; los
       demas dicen con que cierre van (ver partsOf). Tocar un cierre lo selecciona: su detalle se ve debajo. -->
  <section class="card calendar" aria-labelledby="calendar-title">
    <header class="cal-head">
      <button type="button" class="cal-arrow" :disabled="!canPrev" aria-label="Mes anterior" @click="shiftMonth(-1)">
        <ChevronLeft :size="20" :stroke-width="2" aria-hidden="true" />
      </button>
      <h2 id="calendar-title" class="cal-title">{{ monthTitle }}</h2>
      <button type="button" class="cal-arrow" :disabled="!canNext" aria-label="Mes siguiente" @click="shiftMonth(1)">
        <ChevronRight :size="20" :stroke-width="2" aria-hidden="true" />
      </button>
      <p class="cal-summary muted tabular-nums">
        <template v-if="monthClosings.length">
          {{ monthClosings.length }} {{ monthClosings.length === 1 ? "cierre" : "cierres" }} ·
          {{ formatPrice(monthTotal) }}
          <template v-if="monthShort"> · {{ monthShort }} con faltante</template>
        </template>
        <template v-else>Sin cierres este mes</template>
      </p>
    </header>

    <div class="grid" role="grid" :aria-label="`Cierres de ${monthTitle}`">
      <div v-for="w in WEEKDAYS" :key="w" class="weekday" role="columnheader">{{ w }}</div>
      <div
        v-for="cell in cells"
        :key="cell.key"
        class="day"
        role="gridcell"
        :class="{ outside: !cell.inMonth, today: cell.key === today, covered: covered.has(cell.key), future: cell.key > today }"
      >
        <span class="day-number">{{ cell.day }}</span>
        <button
          v-for="e in byDay.get(cell.key) ?? []"
          :key="e.closing.id"
          type="button"
          class="chip"
          :class="[differenceClass(e.closing.differenceCents), { selected: e.closing.id === selectedId, partial: !e.isLast }]"
          :aria-pressed="e.closing.id === selectedId"
          :aria-label="chipLabel(e, cell.key)"
          @click="emit('select', e.closing.id === selectedId ? '' : e.closing.id)"
        >
          <strong class="tabular-nums">{{ compact(e.amountCents) }}</strong>
          <span class="chip-status">{{ e.isLast ? differenceText(e.closing) : `Con el cierre del ${dayNumber(e.lastDay)}` }}</span>
        </button>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { ChevronLeft, ChevronRight } from "lucide-vue-next";
import { useStoreTime } from "~/composables/useStoreTime";

interface ClosingLite {
  id: string;
  periodStart: string;
  periodEnd: string;
  totalCents: number;
  differenceCents: number;
  /** Lo de cada dia si el cierre abarca varios (vacio si es de uno). */
  days?: { date: string; totalCents: number }[];
}
/** Lo que sale en un dia del calendario: un cierre entero o, si abarca varios dias, su parte de ese dia. */
interface DayEntry {
  closing: ClosingLite;
  amountCents: number;
  isLast: boolean;
  firstDay: string;
  lastDay: string;
}

const props = defineProps<{ closings: ClosingLite[]; selectedId: string }>();
const emit = defineEmits<{ select: [id: string] }>();

const WEEKDAYS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const { timeZone } = useStoreTime();

const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
/** "YYYY-MM-DD" de un instante en la zona del local. */
const storeDay = (ms: number) => dayFormatter.format(new Date(ms));
const today = storeDay(Date.now());

function addDays(key: string, n: number) {
  const d = new Date(`${key}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Dias que cubre un cierre: del dia en que empieza al ultimo (el fin es exclusivo: 0:00 es del dia anterior). */
function daysOf(c: ClosingLite) {
  const first = storeDay(Date.parse(c.periodStart));
  const last = storeDay(Math.max(Date.parse(c.periodStart), Date.parse(c.periodEnd) - 1));
  return { first, last };
}

/**
 * Como se reparte un cierre en el calendario. De un dia: entero en su ultimo dia. De varios: cada
 * dia con lo que se cobro en el, y el arqueo en el ultimo dia en que se cobro algo (un cierre de
 * dias sin cerrar hecho a la mañana siguiente no acaba en un dia vacio). Si solo se cobro en un
 * dia, sale entero en ese dia.
 */
function partsOf(c: ClosingLite) {
  const { first, last } = daysOf(c);
  const sold = first !== last ? (c.days ?? []).filter((d) => d.totalCents > 0).sort((a, b) => (a.date < b.date ? -1 : 1)) : [];
  if (sold.length <= 1) {
    const day = sold[0]?.date ?? last;
    return { first: day, last: day, parts: [{ date: day, cents: c.totalCents }] };
  }
  return { first, last: sold[sold.length - 1].date, parts: sold.map((d) => ({ date: d.date, cents: d.totalCents })) };
}

const byDay = computed(() => {
  const map = new Map<string, DayEntry[]>();
  // Del mas antiguo al mas reciente, para que dos cierres del mismo dia salgan en orden
  for (const c of [...props.closings].reverse()) {
    const { first, last, parts } = partsOf(c);
    for (const p of parts) {
      const entry = { closing: c, amountCents: p.cents, isLast: p.date === last, firstDay: first, lastDay: last };
      map.set(p.date, [...(map.get(p.date) ?? []), entry]);
    }
  }
  return map;
});
const covered = computed(() => {
  const set = new Set<string>();
  for (const c of props.closings) {
    const { first, last } = daysOf(c);
    for (let d = first, i = 0; d <= last && i < 62; d = addDays(d, 1), i++) set.add(d);
  }
  return set;
});

// ---------- Mes visible ----------
const month = ref(today.slice(0, 7)); // "YYYY-MM"
const oldestMonth = computed(() => {
  const oldest = props.closings[props.closings.length - 1];
  return oldest ? partsOf(oldest).last.slice(0, 7) : month.value;
});
const canPrev = computed(() => month.value > oldestMonth.value);
const canNext = computed(() => month.value < today.slice(0, 7));
function shiftMonth(delta: number) {
  const [y, m] = month.value.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  month.value = d.toISOString().slice(0, 7);
}
// Al seleccionar un cierre desde fuera, se va a su mes.
watch(
  () => props.selectedId,
  (id) => {
    const c = props.closings.find((x) => x.id === id);
    if (c) month.value = partsOf(c).last.slice(0, 7);
  },
);

const monthTitle = computed(() => {
  const text = new Date(`${month.value}-15T12:00:00Z`).toLocaleDateString("es-CO", { month: "long", year: "numeric", timeZone: "UTC" });
  return text.charAt(0).toUpperCase() + text.slice(1);
});

/** Semanas completas (lunes a domingo) que contienen el mes. */
const cells = computed(() => {
  const first = `${month.value}-01`;
  const weekday = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7; // 0 = lunes
  const start = addDays(first, -weekday);
  const out: { key: string; day: number; inMonth: boolean }[] = [];
  for (let i = 0; i < 42; i++) {
    const key = addDays(start, i);
    if (i % 7 === 0 && i > 0 && key.slice(0, 7) > month.value) break;
    out.push({ key, day: Number(key.slice(8)), inMonth: key.slice(0, 7) === month.value });
  }
  return out;
});

const monthClosings = computed(() => props.closings.filter((c) => partsOf(c).last.startsWith(month.value)));
const monthTotal = computed(() => monthClosings.value.reduce((n, c) => n + c.totalCents, 0));
const monthShort = computed(() => monthClosings.value.filter((c) => c.differenceCents < 0).length);

// ---------- Formatos ----------
function differenceClass(cents: number) {
  return cents === 0 ? "even" : cents < 0 ? "short" : "over";
}
function differenceText(c: ClosingLite) {
  if (c.differenceCents === 0) return "Cuadra";
  return `${c.differenceCents < 0 ? "Falta" : "Sobra"} ${formatPrice(Math.abs(c.differenceCents))}`;
}
function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
function compact(value: number) {
  if (value >= 1_000_000) return `$ ${(value / 1_000_000).toLocaleString("es-CO", { maximumFractionDigits: 2 })} M`;
  if (value >= 1_000) return `$ ${(value / 1_000).toLocaleString("es-CO", { maximumFractionDigits: 1 })} mil`;
  return `$ ${value}`;
}
function dayNumber(key: string) {
  return Number(key.slice(8));
}
function chipLabel(e: DayEntry, key: string) {
  if (e.firstDay === e.lastDay) return `Cierre del ${formatDay(key)}: ${formatPrice(e.amountCents)}, ${differenceText(e.closing)}`;
  const range = `cierre del ${formatDay(e.firstDay)} al ${formatDay(e.lastDay)} (${formatPrice(e.closing.totalCents)} en total)`;
  if (!e.isLast) return `${formatDay(key)}: ${formatPrice(e.amountCents)}, va con el ${range}`;
  return `${formatDay(key)}: ${formatPrice(e.amountCents)}, ${range}, ${differenceText(e.closing)}`;
}
function formatDay(key: string) {
  return new Date(`${key}T12:00:00Z`).toLocaleDateString("es-CO", { day: "numeric", month: "long", timeZone: "UTC" });
}
</script>

<style scoped>
.calendar { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.cal-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.cal-title { font-size: 17px; margin: 0; min-width: 150px; text-align: center; }
.cal-arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--text);
  cursor: pointer;
}
.cal-arrow:disabled { opacity: 0.35; cursor: default; }
.cal-summary { margin: 0 0 0 auto; font-size: 13px; }

.grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.weekday { font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-muted); text-align: center; padding-bottom: 2px; }
.day {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-height: 84px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: 8px;
  min-width: 0;
}
.day.covered { background: var(--surface-alt); }
.day.outside { opacity: 0.4; }
.day.future { border-style: dashed; }
.day-number { font-size: 12px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.day.today .day-number {
  align-self: flex-start;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font-weight: 700;
}

.chip {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 1px;
  width: 100%;
  min-width: 0;
  padding: 5px 7px;
  border: 1px solid var(--border-strong);
  border-left: 3px solid var(--accent-strong);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.chip strong { font-size: 13px; }
.chip-status { font-size: 11px; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 100%; }
.chip.short { border-left-color: var(--danger); }
/* Parte de un cierre de varios dias que no lleva el arqueo: borde discontinuo */
.chip.partial { border-left-style: dashed; }
.chip.partial .chip-status { color: var(--text-muted); }
.chip.short .chip-status { color: var(--danger); }
.chip.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
</style>
