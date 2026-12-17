<template>
  <section class="customers-admin wide-layout">
    <!-- Listado. En movil, con una ficha abierta se oculta (la ficha ocupa la pantalla); en pantallas
         anchas apaisadas sigue en la columna de la derecha y la ficha se abre a la izquierda. -->
    <aside class="wide-aside wide-aside--sticky" :class="{ 'hidden-narrow': selectedId }">
      <div class="list-header">
        <h2>Clientes <span v-if="total !== null" class="muted">({{ total }})</span></h2>
        <!-- Gestion: las cuentas de prueba (marcadas y las que lo parecen por el correo) -->
        <button v-if="isGestion" type="button" class="button secondary test-filter" :class="{ active: testOnly }" :aria-pressed="testOnly" @click="testOnly = !testOnly">
          <FlaskConical :size="15" :stroke-width="1.8" aria-hidden="true" /> De prueba
        </button>
      </div>
      <input
        v-model="search"
        class="search"
        type="search" autocomplete="off"
        placeholder="Buscar por nombre, email o código"
        aria-label="Buscar clientes"
      />

      <p v-if="listLoading && !customers.length" class="muted">Cargando clientes…</p>
      <p v-if="listError" class="muted" style="color: var(--danger)">{{ listError }}</p>
      <template v-if="!listLoading && !listError && !customers.length">
        <EmptyState v-if="testOnly" :icon="FlaskConical" title="No hay cuentas de prueba">Ni marcadas ni con un correo de pruebas (como @example.com o .local).</EmptyState>
        <EmptyState v-else-if="search.trim()" :icon="SearchX" title="Ningún cliente coincide con la búsqueda" />
        <EmptyState v-else :icon="Users" title="Todavía no hay clientes registrados" />
      </template>

      <button v-for="c in customers" :key="c.id" type="button" class="card row customer-row" :class="{ selected: c.id === selectedId }" @click="openDetail(c.id)">
        <UserAvatar :avatar="c.avatar" :name="c.name" :size="36" />
        <div class="row-info">
          <strong>{{ c.name }}</strong> <span class="code">{{ c.customerCode }}</span>
          <span v-if="c.isTest" class="test-badge">Prueba</span>
          <span v-else-if="isGestion && c.looksLikeTest" class="test-badge maybe" title="Su correo parece de prueba">¿Prueba?</span>
          <p class="muted">{{ c.email || c.phone }}</p>
          <p class="muted">
            {{ c.ordersCount }} {{ c.ordersCount === 1 ? "pedido" : "pedidos" }}
            · {{ formatPrice(c.spentCents) }}
            <template v-if="c.lastOrderAt"> · último {{ formatDate(c.lastOrderAt) }}</template>
          </p>
        </div>
        <div class="row-side">
          <span class="stamps-pill" :class="{ reward: c.rewardAvailable }">
            {{ c.stampsBalance }} {{ c.stampsBalance === 1 ? "sello" : "sellos" }}
          </span>
          <span v-if="c.rewardAvailable" class="muted reward-label">Recompensa</span>
        </div>
      </button>

      <button
        v-if="total !== null && customers.length < total"
        class="button secondary load-more"
        type="button"
        :disabled="listLoading"
        @click="loadMore"
      >
        {{ listLoading ? "Cargando…" : "Cargar más" }}
      </button>
    </aside>

    <!-- Ficha de un cliente -->
    <div v-if="selectedId" class="wide-main customer-detail" :data-tab="detailTab">
      <!-- En movil, con la ficha cargada, se vuelve con el chevron junto al nombre (ver detail-name) -->
      <button class="button secondary back" :class="{ 'has-detail': detail }" type="button" @click="closeDetail">
        <span class="back-narrow">← Clientes</span><span class="back-wide">Cerrar ficha</span>
      </button>

      <p v-if="detailLoading && !detail" class="muted">Cargando cliente…</p>
      <p v-if="detailError" class="muted" style="color: var(--danger)">{{ detailError }}</p>

      <template v-if="detail">
        <header class="detail-header">
          <!-- Pantalla ancha: cerrar la ficha (el listado sigue al lado); en movil se vuelve con el chevron -->
          <button class="close-detail" type="button" aria-label="Cerrar ficha" title="Cerrar ficha" @click="closeDetail">
            <X :size="22" :stroke-width="2" aria-hidden="true" />
          </button>
          <h2 class="detail-name">
            <button class="back-chevron" type="button" aria-label="Volver a clientes" title="Volver a clientes" @click="closeDetail">
              <ChevronLeft :size="28" :stroke-width="2" aria-hidden="true" />
            </button>
            <UserAvatar :avatar="detail.customer.avatar" :name="detail.customer.name" :size="44" />
            {{ detail.customer.name }}
          </h2>
          <p class="muted">
            <span class="code">{{ detail.customer.customerCode }}</span>
            · {{ detail.customer.email || detail.customer.phone }}
            · cliente desde {{ formatDate(detail.customer.createdAt) }}
          </p>
          <!-- Cumpleaños: el cliente lo indica una vez desde su cuenta; despues solo lo cambia el personal -->
          <div class="birthday-row">
            <Cake :size="16" :stroke-width="1.8" aria-hidden="true" />
            <template v-if="!editingBirthday">
              <span>{{ detail.customer.birthday ? formatBirthday(detail.customer.birthday) : "Sin cumpleaños" }}</span>
              <button type="button" class="link-button" @click="startBirthday">{{ detail.customer.birthday ? "Cambiar" : "Añadir" }}</button>
            </template>
            <form v-else class="birthday-form" @submit.prevent="saveBirthday(birthdayDraft)">
              <BirthdayInput v-model="birthdayDraft" label="Cumpleaños del cliente" :disabled="birthdayBusy" />
              <button class="button secondary" type="submit" :disabled="birthdayBusy || !birthdayDraft">Guardar</button>
              <button v-if="detail.customer.birthday" class="button secondary" type="button" :disabled="birthdayBusy" @click="saveBirthday(null)">Quitar</button>
              <button class="button secondary" type="button" :disabled="birthdayBusy" @click="editingBirthday = false">Cancelar</button>
            </form>
          </div>
          <p v-if="birthdayError" class="muted" style="color: var(--danger)" role="alert">{{ birthdayError }}</p>
        </header>

        <!-- Movil y vertical: una parte de la ficha cada vez (en pantalla ancha, todo a la vez) -->
        <MobileTabs v-model="detailTab" :tabs="detailTabs" label="Partes de la ficha" />

        <div class="stats detail-part" data-part="resumen">
          <div class="card stat"><span class="stat-value">{{ detail.customer.ordersCount }}</span><span class="muted">pedidos</span></div>
          <div class="card stat"><span class="stat-value">{{ detail.customer.deliveredCount }}</span><span class="muted">entregados</span></div>
          <div class="card stat"><span class="stat-value">{{ detail.customer.cancelledCount }}</span><span class="muted">cancelados</span></div>
          <div class="card stat"><span class="stat-value">{{ formatPrice(detail.customer.spentCents) }}</span><span class="muted">gastado</span></div>
        </div>

        <section class="card stamps-card detail-part" data-part="resumen">
          <div class="stamps-head">
            <div>
              <p class="eyebrow">Sellos</p>
              <p class="stamps-balance">{{ detail.customer.stampsBalance }} de {{ detail.rewardThreshold }} sellos</p>
            </div>
            <!-- El canje va en el pedido (descuento "Canje de sellos"), ligado al ticket. -->
            <p v-if="detail.customer.rewardAvailable" class="muted reward-hint">
              Recompensa disponible: se canjea en el pedido, con el descuento «Canje de sellos».
            </p>
          </div>
          <StampsGrid class="card-stamps" :balance="detail.customer.stampsBalance" :threshold="detail.rewardThreshold" :stamps="detail.cardStamps" />

          <form class="adjust-form" @submit.prevent="adjust">
            <span class="muted">Ajustar sellos (p. ej. al pasar una tarjeta de cartón o corregir un error). En el motivo no pongas datos personales.</span>
            <div class="adjust-row">
              <input v-model.number="adjustStamps" type="number" step="1" min="-100" max="100" placeholder="± sellos" aria-label="Sellos a sumar o restar" required />
              <input v-model="adjustNote" type="text" maxlength="200" placeholder="Motivo" aria-label="Motivo" required />
              <button class="button secondary" type="submit" :disabled="stampsBusy || !adjustStamps || !adjustNote.trim()">
                Aplicar
              </button>
            </div>
          </form>
          <p v-if="stampsMessage" class="muted" :style="{ color: stampsError ? 'var(--danger)' : 'var(--accent-strong)' }">
            {{ stampsMessage }}
          </p>
        </section>

        <!-- Cuentas de prueba (solo gestion): se marcan y, marcadas, se pueden borrar enteras -->
        <section v-if="isGestion" class="card test-card detail-part" data-part="resumen">
          <label class="test-toggle">
            <input type="checkbox" role="switch" :checked="detail.customer.isTest" :disabled="testBusy" @change="setTest(($event.target as HTMLInputElement).checked)" />
            <span>
              <strong>Cuenta de prueba</strong>
              <span class="muted"> · se puede borrar entera, con sus pedidos, sellos, fotos y opiniones</span>
            </span>
          </label>
          <p v-if="!detail.customer.isTest && detail.customer.looksLikeTest" class="muted test-hint">Su correo parece de prueba.</p>
          <template v-if="detail.customer.isTest">
            <button v-if="!purgeOpen" type="button" class="button secondary danger-button" @click="openPurge">
              <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Borrar cliente de prueba…
            </button>
            <form v-else class="purge" @submit.prevent="purge">
              <p v-if="!purgePreview" class="muted">Calculando lo que se borra…</p>
              <template v-else>
                <p class="purge-title">Se borrará para siempre, sin poder deshacerlo:</p>
                <ul class="purge-list">
                  <li>La cuenta ({{ detail.customer.name }}, {{ detail.customer.email || "sin correo" }})</li>
                  <li>
                    {{ purgePreview.orders }} {{ purgePreview.orders === 1 ? "pedido" : "pedidos" }}<template v-if="purgePreview.spentCents"> ({{ formatPrice(purgePreview.spentCents) }} cobrados)</template>:
                    lo que consumieron vuelve al stock
                  </li>
                  <li>{{ purgePreview.stampMovements }} {{ purgePreview.stampMovements === 1 ? "movimiento" : "movimientos" }} de sellos</li>
                  <li>
                    {{ purgePreview.photos }} {{ purgePreview.photos === 1 ? "foto" : "fotos" }}<template v-if="purgePreview.publishedPhotos">, {{ purgePreview.publishedPhotos }} {{ purgePreview.publishedPhotos === 1 ? "publicada en la carta (deja de salir)" : "publicadas en la carta (dejan de salir)" }}</template>
                  </li>
                  <li>{{ purgePreview.reviews }} {{ purgePreview.reviews === 1 ? "opinión" : "opiniones" }}</li>
                  <li v-if="purgePreview.sheetRows">{{ purgePreview.sheetRows }} {{ purgePreview.sheetRows === 1 ? "fila" : "filas" }} de la hoja de Google</li>
                </ul>
                <p class="muted">Los cierres de caja ya hechos no cambian.</p>
                <p v-if="purgePreview.openOrders" class="purge-blocked" role="alert">
                  Tiene {{ purgePreview.openOrders }} {{ purgePreview.openOrders === 1 ? "pedido" : "pedidos" }} sin cerrar: ciérralos o cancélalos antes.
                </p>
                <label v-else class="purge-confirm">
                  <span>Para confirmar, escribe su código: <span class="code">{{ detail.customer.customerCode }}</span></span>
                  <input v-model="purgeCode" type="text" autocomplete="off" autocapitalize="characters" :placeholder="detail.customer.customerCode" aria-label="Código del cliente" />
                </label>
              </template>
              <div class="purge-actions">
                <button
                  class="button danger-solid"
                  type="submit"
                  :disabled="purgeBusy || !purgePreview || !!purgePreview.openOrders || purgeCode.trim().toUpperCase() !== detail.customer.customerCode.toUpperCase()"
                >
                  {{ purgeBusy ? "Borrando…" : "Borrar para siempre" }}
                </button>
                <button class="button secondary" type="button" :disabled="purgeBusy" @click="purgeOpen = false">Cancelar</button>
              </div>
            </form>
          </template>
          <p v-if="testError" class="muted" style="color: var(--danger)" role="alert">{{ testError }}</p>
        </section>

        <section class="detail-section detail-part" data-part="pedidos">
          <h3>Pedidos</h3>
          <EmptyState v-if="!detail.orders.length" :icon="ShoppingBag" title="Todavía no ha hecho ningún pedido">Aparecerán aquí cuando se le asocie un pedido.</EmptyState>
          <div v-for="order in detail.orders" :key="order.id" class="card row">
            <div class="row-info">
              <span class="code">{{ order.code }}</span>
              <p>{{ itemsSummary(order.items) }}</p>
              <p class="muted">{{ formatDateTime(order.createdAt) }} · {{ formatPrice(order.totalCents) }}</p>
            </div>
            <span class="status-badge" :class="`status-${order.status}`">{{ STATUS_LABELS[order.status] ?? order.status }}</span>
          </div>
        </section>

        <section class="detail-section detail-part" data-part="sellos">
          <h3>Historial de sellos</h3>
          <EmptyState v-if="!detail.stamps.length" :icon="Stamp" title="Sin movimientos de sellos">Los sellos ganados, canjeados y ajustados se registran aquí.</EmptyState>
          <div v-for="m in detail.stamps" :key="m.id" class="card row">
            <div class="row-info">
              <strong>{{ REASON_LABELS[m.reason] ?? m.reason }}</strong>
              <span v-if="m.orderCode" class="muted"> · {{ m.orderCode }}</span>
              <p v-if="m.items?.length && m.reason === 'pedido'">{{ stampItemsLabel(m.items) }}</p>
              <p v-if="m.note || m.staffName" class="muted">
                {{ [m.note, m.staffName && `por ${m.staffName}`].filter(Boolean).join(" · ") }}
              </p>
              <p class="muted">{{ formatDateTime(m.createdAt) }}</p>
            </div>
            <span class="stamps-delta" :class="{ negative: m.stamps < 0 }">{{ m.stamps > 0 ? "+" : "" }}{{ m.stamps }}</span>
          </div>
        </section>
      </template>
    </div>
    <!-- Solo en pantallas anchas: la columna de la ficha no queda vacia -->
    <div v-else class="wide-main detail-placeholder">
      <EmptyState :icon="UserSearch" title="Elige un cliente del listado">Aquí verás su ficha: sellos, pedidos y movimientos.</EmptyState>
    </div>
  </section>
</template>

<script setup lang="ts">
import MobileTabs from "~/components/MobileTabs.vue";
import { Cake, ChevronLeft, FlaskConical, SearchX, ShoppingBag, Stamp, Trash2, UserSearch, Users, X } from "lucide-vue-next";
import { useStaffAuth } from "~/composables/useAuth";
import BirthdayInput from "~/components/BirthdayInput.vue";
import { formatBirthday, type Birthday } from "~/composables/useBirthday";
import EmptyState from "~/components/EmptyState.vue";
import { gql } from "graphql-tag";
import UserAvatar from "~/components/UserAvatar.vue";

interface CustomerSummary {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  customerCode: string;
  avatar?: string | null;
  birthday: Birthday | null;
  createdAt: string;
  ordersCount: number;
  deliveredCount: number;
  cancelledCount: number;
  spentCents: number;
  lastOrderAt: string | null;
  stampsBalance: number;
  rewardAvailable: boolean;
  isTest: boolean;
  looksLikeTest: boolean;
}

const SUMMARY_FIELDS = `
  id name email phone customerCode avatar birthday { month day } createdAt
  ordersCount deliveredCount cancelledCount spentCents lastOrderAt
  stampsBalance rewardAvailable isTest looksLikeTest
`;
const CUSTOMERS_QUERY = gql`
  query Customers($search: String, $limit: Int, $offset: Int, $testOnly: Boolean) {
    customers(search: $search, limit: $limit, offset: $offset, testOnly: $testOnly) {
      total
      items { ${SUMMARY_FIELDS} }
    }
  }
`;
const DETAIL_QUERY = gql`
  query CustomerDetail($id: ID!) {
    customerDetail(id: $id) {
      rewardThreshold
      customer { ${SUMMARY_FIELDS} }
      orders { id code status totalCents createdAt items { name quantity } }
      stamps { id stamps reason note orderCode staffName createdAt items { name stamps } }
      cardStamps { source productName orderCode note earnedAt }
    }
  }
`;
const ADJUST = gql`
  mutation AdjustCustomerStamps($customerId: ID!, $stamps: Int!, $note: String!) {
    adjustCustomerStamps(customerId: $customerId, stamps: $stamps, note: $note) { balance }
  }
`;

const SET_BIRTHDAY = gql`
  mutation SetCustomerBirthday($customerId: ID!, $month: Int, $day: Int) {
    setCustomerBirthday(customerId: $customerId, month: $month, day: $day) { month day }
  }
`;

const SET_TEST = gql`
  mutation SetCustomerTest($customerId: ID!, $isTest: Boolean!) {
    setCustomerTest(customerId: $customerId, isTest: $isTest)
  }
`;
const PURGE_PREVIEW = gql`
  query CustomerPurgePreview($id: ID!) {
    customerPurgePreview(id: $id) { orders openOrders spentCents stampMovements photos publishedPhotos reviews sheetRows }
  }
`;
const PURGE = gql`
  mutation PurgeTestCustomer($customerId: ID!, $confirmCode: String!) {
    purgeTestCustomer(customerId: $customerId, confirmCode: $confirmCode) { orders }
  }
`;

const { staff } = useStaffAuth();
const isGestion = computed(() => staff.value?.role === "gestion");

const PAGE_SIZE = 25;
const STATUS_LABELS: Record<string, string> = {
  NUEVO: "Nuevo",
  EN_PREPARACION: "En preparación",
  LISTO: "Listo",
  ENTREGADO: "Entregado",
  CANCELADO: "Cancelado",
};
/** "Latte ×2, Americano": los productos que dieron los sellos de un pedido. */
const stampItemsLabel = (items: { name: string; stamps: number }[]) => items.map((i) => (i.stamps > 1 ? `${i.name} ×${i.stamps}` : i.name)).join(", ");
const REASON_LABELS: Record<string, string> = { pedido: "Pedido", canje: "Canje", ajuste: "Ajuste", foto: "Foto publicada en la carta" };

const { formatDateTime } = useStoreTime();
function formatDate(iso: string) {
  return formatDateTime(iso).replace(/,.*$/, "");
}
function itemsSummary(items: { name: string; quantity: number }[]) {
  return items.map((i) => `${i.quantity}× ${i.name}`).join(", ");
}
function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}

// Las consultas van con defaultClient.query + network-only (como el historial de pedidos):
// son datos que cambian por acciones de otros (pedidos, sellos) y aqui interesa verlos al dia.
function apollo() {
  return useNuxtApp().$apollo.defaultClient;
}

// --- Listado ---
const search = ref("");
const testOnly = ref(false);
watch(testOnly, () => loadPage(true));
const customers = ref<CustomerSummary[]>([]);
const total = ref<number | null>(null);
const listLoading = ref(false);
const listError = ref("");
let listRequest = 0;

async function loadPage(reset: boolean) {
  const request = ++listRequest;
  listLoading.value = true;
  listError.value = "";
  try {
    const { data } = await apollo().query({
      query: CUSTOMERS_QUERY,
      variables: { search: search.value.trim() || null, limit: PAGE_SIZE, offset: reset ? 0 : customers.value.length, testOnly: testOnly.value || null },
      fetchPolicy: "network-only",
    });
    if (request !== listRequest) return; // llego tarde: ya hay otra busqueda en marcha
    customers.value = reset ? [...data.customers.items] : [...customers.value, ...data.customers.items];
    total.value = data.customers.total;
  } catch (err: any) {
    if (request === listRequest) listError.value = err?.message ?? "No se pudieron cargar los clientes";
  } finally {
    if (request === listRequest) listLoading.value = false;
  }
}

function loadMore() {
  loadPage(false);
}

let searchTimer: ReturnType<typeof setTimeout> | null = null;
watch(search, () => {
  if (searchTimer) clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadPage(true), 300);
});
onMounted(() => loadPage(true));
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer);
});

// --- Ficha ---
const selectedId = ref("");
const detail = ref<any>(null);
const detailLoading = ref(false);
const detailError = ref("");

async function loadDetail() {
  detailLoading.value = true;
  detailError.value = "";
  try {
    const { data } = await apollo().query({
      query: DETAIL_QUERY,
      variables: { id: selectedId.value },
      fetchPolicy: "network-only",
    });
    detail.value = data.customerDetail;
  } catch (err: any) {
    detailError.value = err?.message ?? "No se pudo cargar el cliente";
  } finally {
    detailLoading.value = false;
  }
}

// Pestañas de la ficha en movil; cada cliente se abre por el resumen.
const detailTab = ref("resumen");
const detailTabs = computed(() => [
  { id: "resumen", label: "Resumen" },
  { id: "pedidos", label: "Pedidos", count: detail.value?.orders.length ?? null },
  { id: "sellos", label: "Sellos", count: detail.value?.stamps.length ?? null },
]);

// --- Cumpleaños ---
const editingBirthday = ref(false);
const birthdayDraft = ref<Birthday | null>(null);
const birthdayBusy = ref(false);
const birthdayError = ref("");

function startBirthday() {
  birthdayDraft.value = detail.value?.customer.birthday ?? null;
  birthdayError.value = "";
  editingBirthday.value = true;
}
/** null lo quita. */
async function saveBirthday(value: Birthday | null) {
  if (!detail.value) return;
  birthdayBusy.value = true;
  birthdayError.value = "";
  try {
    const { data } = await apollo().mutate({
      mutation: SET_BIRTHDAY,
      variables: { customerId: detail.value.customer.id, month: value?.month ?? null, day: value?.day ?? null },
    });
    const birthday = data?.setCustomerBirthday ?? null;
    detail.value = { ...detail.value, customer: { ...detail.value.customer, birthday } };
    // Los resultados de Apollo son de solo lectura: se sustituye la fila del listado
    customers.value = customers.value.map((c) => (c.id === detail.value.customer.id ? { ...c, birthday } : c));
    editingBirthday.value = false;
  } catch (err: any) {
    birthdayError.value = err?.message ?? "No se pudo guardar el cumpleaños";
  } finally {
    birthdayBusy.value = false;
  }
}

function openDetail(id: string) {
  editingBirthday.value = false;
  purgeOpen.value = false;
  testError.value = "";
  birthdayError.value = "";
  selectedId.value = id;
  detailTab.value = "resumen";
  detail.value = null;
  stampsMessage.value = "";
  adjustStamps.value = null;
  adjustNote.value = "";
  loadDetail();
}

function closeDetail() {
  selectedId.value = "";
  detail.value = null;
  // Al volver, el listado refleja los cambios de sellos hechos en la ficha.
  loadPage(true);
}

// --- Cuentas de prueba (gestion) ---
const testBusy = ref(false);
const testError = ref("");
const purgeOpen = ref(false);
const purgePreview = ref<{
  orders: number;
  openOrders: number;
  spentCents: number;
  stampMovements: number;
  photos: number;
  publishedPhotos: number;
  reviews: number;
  sheetRows: number;
} | null>(null);
const purgeCode = ref("");
const purgeBusy = ref(false);

async function setTest(isTest: boolean) {
  if (!detail.value) return;
  const id = detail.value.customer.id;
  testBusy.value = true;
  testError.value = "";
  try {
    await apollo().mutate({ mutation: SET_TEST, variables: { customerId: id, isTest } });
    detail.value = { ...detail.value, customer: { ...detail.value.customer, isTest } };
    customers.value = customers.value.map((c) => (c.id === id ? { ...c, isTest } : c));
    if (!isTest) purgeOpen.value = false;
  } catch (err: any) {
    testError.value = err?.message ?? "No se pudo guardar";
  } finally {
    testBusy.value = false;
  }
}

async function openPurge() {
  if (!detail.value) return;
  purgeOpen.value = true;
  purgePreview.value = null;
  purgeCode.value = "";
  testError.value = "";
  try {
    const { data } = await apollo().query({ query: PURGE_PREVIEW, variables: { id: detail.value.customer.id }, fetchPolicy: "network-only" });
    purgePreview.value = data.customerPurgePreview;
  } catch (err: any) {
    purgeOpen.value = false;
    testError.value = err?.message ?? "No se pudo calcular lo que se borra";
  }
}

async function purge() {
  if (!detail.value) return;
  purgeBusy.value = true;
  testError.value = "";
  try {
    await apollo().mutate({ mutation: PURGE, variables: { customerId: detail.value.customer.id, confirmCode: purgeCode.value } });
    purgeOpen.value = false;
    closeDetail(); // recarga el listado, ya sin el cliente
  } catch (err: any) {
    testError.value = err?.message ?? "No se pudo borrar el cliente";
  } finally {
    purgeBusy.value = false;
  }
}

// --- Sellos: ajustes (el canje se hace en el pedido) ---
const stampsBusy = ref(false);
const stampsMessage = ref("");
const stampsError = ref(false);
const adjustStamps = ref<number | null>(null);
const adjustNote = ref("");

async function runStampsAction(action: () => Promise<unknown>, okMessage: string) {
  stampsBusy.value = true;
  stampsMessage.value = "";
  stampsError.value = false;
  try {
    await action();
    stampsMessage.value = okMessage;
    await loadDetail();
    return true;
  } catch (err: any) {
    stampsError.value = true;
    stampsMessage.value = err?.message ?? "No se pudo aplicar el cambio";
    return false;
  } finally {
    stampsBusy.value = false;
  }
}

async function adjust() {
  const stamps = adjustStamps.value ?? 0;
  const { mutate } = useMutation(ADJUST);
  const ok = await runStampsAction(
    () => mutate({ customerId: selectedId.value, stamps, note: adjustNote.value.trim() }),
    `${stamps > 0 ? "Sumados" : "Restados"} ${Math.abs(stamps)} ${Math.abs(stamps) === 1 ? "sello" : "sellos"} ✓`
  );
  if (ok) {
    adjustStamps.value = null;
    adjustNote.value = "";
  }
}
</script>

<style scoped>
/* Ficha en movil: solo la parte de la pestaña elegida; el titulo de seccion sobra (lo dice la pestaña) */
@media (max-width: 999px), (orientation: portrait) {
  .customer-detail[data-tab="resumen"] .detail-part:not([data-part="resumen"]),
  .customer-detail[data-tab="pedidos"] .detail-part:not([data-part="pedidos"]),
  .customer-detail[data-tab="sellos"] .detail-part:not([data-part="sellos"]) { display: none; }
  .customer-detail .detail-section > h3 { display: none; }
  .customer-detail .mobile-tabs { margin: 10px 0 16px; }
}
.customers-admin .wide-main, .customers-admin .wide-aside { gap: 0; }
.hidden-narrow { display: none; }
.back-wide { display: none; }
.back.has-detail { display: none; }
.back-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  margin-left: -10px; /* el icono, no la zona de toque, alineado con el texto de debajo */
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--accent);
  cursor: pointer;
}
.back-chevron:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }
.back-chevron:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.detail-header { position: relative; }
.close-detail {
  display: none;
  position: absolute;
  top: 0;
  right: -6px;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.close-detail:hover { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.close-detail:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.detail-placeholder { display: none; }
.customer-row.selected { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 8%, var(--surface)); }
@media (min-width: 1000px) and (orientation: landscape) {
  .customers-admin .wide-aside.hidden-narrow { display: flex; }
  .detail-placeholder { display: flex; }
  .back-narrow { display: none; }
  .back-wide { display: inline; }
  /* En pantalla ancha la ficha se cierra con la X de arriba a la derecha */
  .back-chevron { display: none; }
  .close-detail { display: inline-flex; }
  .detail-header { padding-right: 40px; }
}
.list-header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.list-header h2 { margin: 0; }
.test-filter { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; }
.test-filter.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent-strong); }
.test-badge {
  display: inline-block;
  margin-left: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  background: #e9b949;
  color: var(--bg);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  vertical-align: 1px;
}
.test-badge.maybe { background: transparent; color: #e9b949; box-shadow: inset 0 0 0 1px #e9b949; }
.test-card { margin-top: 16px; display: flex; flex-direction: column; gap: 10px; }
.test-toggle { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; font-size: 14px; }
.test-toggle input { margin-top: 3px; }
.test-hint { margin: 0; font-size: 13px; }
.danger-button { align-self: flex-start; display: inline-flex; align-items: center; gap: 6px; color: var(--danger); border-color: var(--danger); }
.purge { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid var(--danger); border-radius: 10px; }
.purge p { margin: 0; font-size: 14px; }
.purge-title { font-weight: 700; }
.purge-list { margin: 0; padding-left: 20px; font-size: 14px; line-height: 1.55; }
.purge-blocked { color: var(--danger); font-weight: 600; }
.purge-confirm { display: flex; flex-direction: column; gap: 6px; font-size: 14px; }
.purge-confirm input { max-width: 200px; text-transform: uppercase; }
.purge-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.danger-solid { background: var(--danger); border-color: var(--danger); color: var(--on-danger); }

input {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
  min-width: 0;
}
.search { margin-bottom: 12px; }

.row { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin-top: 10px; }
.row-info { flex: 1; min-width: 0; }
.row-info p { margin: 2px 0 0; }
.detail-name { display: flex; align-items: center; gap: 12px; }
.customer-row { width: 100%; text-align: left; font: inherit; color: inherit; cursor: pointer; }
.customer-row:hover { border-color: var(--accent); }
.row-side { display: flex; flex-direction: column; align-items: flex-end; gap: 4px; flex-shrink: 0; }
.code { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; letter-spacing: 0.06em; color: var(--accent); }

.stamps-pill {
  font-size: 12px;
  font-weight: 700;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--accent);
  color: var(--accent);
  white-space: nowrap;
}
.stamps-pill.reward { background: var(--accent); color: var(--bg); }
.reward-label { font-size: 11px; }
.load-more { margin-top: 14px; }

.back { margin-bottom: 16px; }
.detail-header h2 { margin: 0 0 4px; }
.detail-header p { margin: 0; }

.stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 18px 0; }
.stat { display: flex; flex-direction: column; gap: 2px; padding: 12px; }
.stat-value { font-size: 18px; font-weight: 700; color: var(--text); overflow-wrap: anywhere; }
@media (max-width: 560px) {
  .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

.stamps-card { display: flex; flex-direction: column; gap: 12px; }
.stamps-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.stamps-head .eyebrow { margin: 0; }
.reward-hint { margin: 0; font-size: 13px; }
.stamps-balance { margin: 2px 0 0; font-size: 20px; font-weight: 700; }
.card-stamps { align-self: center; }
.adjust-form { display: flex; flex-direction: column; gap: 6px; }
.adjust-row { display: grid; grid-template-columns: minmax(0, 7rem) minmax(0, 1fr) auto; gap: 8px; }
@media (max-width: 480px) {
  .adjust-row { grid-template-columns: minmax(0, 6rem) minmax(0, 1fr); }
  .adjust-row button { grid-column: span 2; }
}

.detail-section { margin-top: 24px; }
.detail-section h3 { margin: 0 0 4px; }

.stamps-delta { font-weight: 700; color: var(--accent-strong); flex-shrink: 0; }
.stamps-delta.negative { color: var(--danger); }

.status-badge {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 4px 10px;
  border-radius: 999px;
  color: var(--bg);
  background: var(--text-muted);
}
.status-badge.status-NUEVO { background: var(--color4); }
.status-badge.status-EN_PREPARACION { background: var(--color5); }
.status-badge.status-LISTO,
.status-badge.status-ENTREGADO { background: var(--accent-strong); }
.status-badge.status-CANCELADO { background: var(--danger); }
.birthday-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin-top: 6px; font-size: 14px; }
.birthday-form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; flex: 1; min-width: 0; }
.birthday-form > :first-child { flex: 1 1 220px; }
.birthday-row .link-button { border: none; background: none; padding: 2px 0; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
</style>
