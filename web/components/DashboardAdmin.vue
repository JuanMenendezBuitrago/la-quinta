<template>
  <!-- Resumen para gestion: lo de hoy, lo que se debe al personal, clientes nuevos y valoraciones.
       Solo con la propia cuenta: lleva sueldos. -->
  <section class="dashboard wide-head">
    <p v-if="error && !d" class="error" role="alert">No se pudo cargar el resumen.</p>
    <p v-else-if="!d" class="muted">Cargando…</p>

    <template v-if="d">
      <!-- Lo que espera a alguien: los mismos contadores del menu -->
      <div v-if="pending.length" class="pending" role="group" aria-label="Pendiente">
        <button v-for="p in pending" :key="p.id" type="button" class="chip" @click="goToSection(p.id)"><strong class="tabular-nums">{{ p.count }}</strong> {{ p.label }}</button>
      </div>

      <div v-if="today" class="tiles">
        <button type="button" class="card tile" @click="goToSection('caja')">
          <span class="muted">Ventas de hoy</span>
          <strong class="tabular-nums">{{ formatPrice(today.incomeCents) }}</strong>
          <span class="muted tabular-nums">{{ plural(today.ordersCount, "pedido", "pedidos") }}<template v-if="today.ordersCount"> · {{ formatPrice(Math.round(today.incomeCents / today.ordersCount)) }} de media</template></span>
          <span v-if="lastWeek" class="muted tabular-nums">{{ lastWeekLabel }}: {{ formatPrice(lastWeek.incomeCents) }} en todo el día</span>
        </button>
        <button type="button" class="card tile" @click="goToSection('caja')">
          <span class="muted">Gastos de hoy</span>
          <strong class="tabular-nums">{{ formatPrice(today.expensesCents) }}</strong>
          <span class="muted">Los apuntados en caja con fecha de hoy</span>
        </button>
        <div class="card tile">
          <span class="muted">Ventas menos gastos</span>
          <strong class="tabular-nums" :class="{ negative: today.incomeCents < today.expensesCents }">{{ formatPrice(today.incomeCents - today.expensesCents) }}</strong>
          <span class="muted">Sin contar sueldos ni gastos fijos</span>
        </div>
      </div>

      <div class="columns">
        <section class="card block" aria-labelledby="dash-staff">
          <h2 id="dash-staff"><span>Se le debe al personal</span><span class="tabular-nums">{{ formatPrice(owedCents) }}</span></h2>
          <EmptyState v-if="!d.staffPayOverview.length" :icon="Users" title="Nadie tiene horas ni pagos pendientes" compact />
          <ul v-else class="rows">
            <li v-for="p in d.staffPayOverview" :key="p.staffId" class="row">
              <UserAvatar :avatar="p.avatar" :name="p.name" :size="32" />
              <span class="row-text">
                <strong>{{ p.name }}</strong>
                <span class="muted tabular-nums">{{ formatHours(p.workedMinutes) }} {{ p.lastPaidDate ? `desde el ${shortDate(p.lastPaidDate)}` : "este mes" }}</span>
                <span v-if="p.problem" class="warn">{{ PROBLEMS[p.problem] }}</span>
              </span>
              <span class="owed">
                <strong class="tabular-nums">{{ p.owedCents == null ? "—" : formatPrice(p.owedCents) }}</strong>
                <span v-if="p.bonusesCents" class="muted tabular-nums">{{ formatPrice(p.bonusesCents) }} en bonuses</span>
              </span>
            </li>
          </ul>
          <button class="link-button" type="button" @click="goToSection('personal')">Ir a Personal</button>
        </section>

        <div class="stack">
          <section class="card block" aria-labelledby="dash-customers">
            <h2 id="dash-customers"><span>Clientes nuevos</span><span class="tabular-nums">{{ newCustomers }}</span></h2>
            <p class="muted note">Altas en los últimos 30 días · {{ plural(d.customerSignups.at(-1)?.total ?? 0, "cliente", "clientes") }} en total</p>
            <CustomerSignupsChart :days="d.customerSignups" />
            <button class="link-button" type="button" @click="goToSection('clientes')">Ir a Clientes</button>
          </section>

          <section class="card block" aria-labelledby="dash-reviews">
            <h2 id="dash-reviews"><span>Últimas valoraciones</span><span v-if="d.reviewStats.count" class="tabular-nums">{{ d.reviewStats.average.toFixed(1).replace(".", ",") }} ★</span></h2>
            <EmptyState v-if="!d.reviews.items.length" :icon="MessageSquareHeart" title="Todavía no hay valoraciones" compact />
            <ul v-else class="rows">
              <li v-for="r in d.reviews.items" :key="r.id" class="review">
                <span class="review-head">
                  <strong>{{ r.customerName }}</strong>
                  <StarRating :model-value="r.rating" display :size="14" />
                  <span class="muted">{{ formatDateTime(r.updatedAt) }}</span>
                </span>
                <span v-if="r.comment" class="comment">{{ r.comment }}</span>
              </li>
            </ul>
            <button class="link-button" type="button" @click="goToSection('opiniones')">Ver todas ({{ d.reviewStats.count }})</button>
          </section>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { MessageSquareHeart, Users } from "lucide-vue-next";
import CustomerSignupsChart from "~/components/CustomerSignupsChart.vue";
import EmptyState from "~/components/EmptyState.vue";
import StarRating from "~/components/StarRating.vue";
import UserAvatar from "~/components/UserAvatar.vue";
import { goToSection, useShownStaffBadges } from "~/composables/useStaffSections";
import { useStoreTime } from "~/composables/useStoreTime";

const PROBLEMS = {
  SIN_FECHA: "Sin fecha de última paga",
  FECHA_ANTIGUA: "Última paga de hace más de un año: revisa la fecha",
  SIN_TARIFA: "Sin tarifa por hora: solo se suman los bonuses",
};
interface StaffRow { staffId: string; name: string; avatar: string | null; lastPaidDate: string | null; workedMinutes: number; bonusesCents: number; owedCents: number | null; problem: keyof typeof PROBLEMS | null }
interface Day { date: string; incomeCents: number; expensesCents: number; ordersCount: number }
interface Dashboard {
  staffPayOverview: StaffRow[];
  cashDailyStats: Day[];
  customerSignups: { date: string; count: number; total: number }[];
  reviews: { items: { id: string; rating: number; comment: string | null; customerName: string; updatedAt: string }[] };
  reviewStats: { count: number; average: number };
}

// 8 dias de caja: hoy y el mismo dia de la semana pasada.
const { result, error } = useQuery<Dashboard>(
  gql`
    query Dashboard {
      staffPayOverview { staffId name avatar lastPaidDate workedMinutes bonusesCents owedCents problem }
      cashDailyStats(days: 8) { date incomeCents expensesCents ordersCount }
      customerSignups(days: 30) { date count total }
      reviews(limit: 5) { items { id rating comment customerName updatedAt } }
      reviewStats { count average }
    }
  `,
  null,
  { fetchPolicy: "network-only", pollInterval: 120_000 }
);
const d = computed(() => result.value ?? null);
const today = computed(() => d.value?.cashDailyStats.at(-1));
const lastWeek = computed(() => (d.value?.cashDailyStats.length === 8 ? d.value.cashDailyStats[0] : undefined));
const owedCents = computed(() => (d.value?.staffPayOverview ?? []).reduce((n, p) => n + (p.owedCents ?? 0), 0));
const newCustomers = computed(() => (d.value?.customerSignups ?? []).reduce((n, x) => n + x.count, 0));

const badges = useShownStaffBadges();
const pending = computed(() =>
  (
    [
      ["cola", "en la cola"],
      ["tareas", "tareas para hoy"],
      ["inventario", "insumos bajo mínimo"],
      ["proveedores", "subidas de coste"],
      ["fotos", "fotos por revisar"],
    ] as const
  ).flatMap(([id, label]) => (badges.value[id] ? [{ id, label, count: badges.value[id]! }] : []))
);

const { formatDateTime } = useStoreTime();
const dateLabel = (date: string, options: Intl.DateTimeFormatOptions) => new Date(`${date}T12:00:00Z`).toLocaleDateString("es-ES", { timeZone: "UTC", ...options });
const shortDate = (date: string) => dateLabel(date, { day: "numeric", month: "short" });
const lastWeekLabel = computed(() => {
  const label = lastWeek.value ? dateLabel(lastWeek.value.date, { weekday: "long", day: "numeric" }) : "";
  return label.charAt(0).toUpperCase() + label.slice(1);
});
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
function formatHours(min: number) {
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60}` : ""}`;
}
</script>

<style scoped>
.dashboard { display: flex; flex-direction: column; gap: 14px; container-type: inline-size; }
.error { margin: 0; color: var(--danger); }
.note { margin: 0; font-size: 13px; }
.pending { display: flex; flex-wrap: wrap; gap: 8px; }
.chip { padding: 7px 14px; border: 1px solid var(--field-border); border-radius: 999px; background: none; color: var(--text); font: inherit; font-size: 13.5px; cursor: pointer; }
.chip:hover { border-color: var(--accent); }
/* En el movil, las ventas a todo el ancho y las otras dos juntas debajo */
.tiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.tile:first-child { grid-column: 1 / -1; }
.tile { display: flex; flex-direction: column; gap: 2px; margin: 0; color: var(--text); font: inherit; text-align: left; }
button.tile { cursor: pointer; }
button.tile:hover { border-color: var(--accent); }
.tile strong { font-size: 24px; line-height: 1.25; }
.tile .muted { font-size: 13px; }
.negative { color: var(--danger); }
.columns, .stack { display: grid; grid-template-columns: minmax(0, 1fr); gap: 14px; align-items: start; }
@container (min-width: 620px) {
  .tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .tile:first-child { grid-column: auto; }
}
@container (min-width: 760px) { .columns { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.block { display: flex; flex-direction: column; gap: 10px; margin: 0; min-width: 0; }
.block h2 { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; margin: 0; font-size: 18px; }
.rows { list-style: none; margin: 0; padding: 0; }
.rows > li { padding: 10px 0; border-top: 1px solid var(--border); }
.row { display: flex; align-items: center; gap: 10px; }
.row-text { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow-wrap: anywhere; }
.owed { display: flex; flex-direction: column; align-items: flex-end; }
.row .muted, .warn { font-size: 13px; }
.warn { color: var(--color5); }
.review { display: flex; flex-direction: column; gap: 4px; }
.review-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.review-head .muted { margin-left: auto; font-size: 12.5px; }
.comment { font-size: 14px; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
.link-button { align-self: flex-start; padding: 4px 0; border: none; background: none; color: var(--accent); font: inherit; font-weight: 600; cursor: pointer; }
.chip:focus-visible, button.tile:focus-visible, .link-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
</style>
