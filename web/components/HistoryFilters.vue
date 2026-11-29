<template>
  <!-- Filtros del historial: cada cambio vuelve a pedir el historial a la API -->
  <div class="card history-filters">
    <div class="filters-grid">
      <label class="field">
        <span class="muted">Desde</span>
        <input v-model="from" type="date" :max="to || undefined" />
      </label>
      <label class="field">
        <span class="muted">Hasta</span>
        <input v-model="to" type="date" :min="from || undefined" />
      </label>
      <label class="field">
        <span class="muted">Personal</span>
        <select v-model="staffId">
          <option value="">Todo el personal</option>
          <option v-for="s in staffOptions" :key="s.id" :value="s.id">{{ s.name }}</option>
        </select>
      </label>
      <label class="field">
        <span class="muted">Mesa</span>
        <select v-model="place">
          <option value="">Todas</option>
          <option v-for="p in PLACE_OPTIONS" :key="p.id" :value="p.id">{{ p.label }}</option>
        </select>
      </label>
      <label class="field">
        <span class="muted">Método de pago</span>
        <select v-model="paymentMethod">
          <option value="">Todos</option>
          <option v-for="m in METHOD_OPTIONS" :key="m.id" :value="m.id">{{ m.label }}</option>
        </select>
      </label>
      <div class="field">
        <label class="muted" for="history-product">Producto</label>
        <div v-if="product" class="customer-chip">
          <strong>{{ product.name }}</strong>
          <button class="link-button" type="button" @click="product = null">Quitar</button>
        </div>
        <!-- Sin tildes y con erratas, como la lista de la compra -->
        <FuzzyCombobox
          v-else
          v-model="productText"
          input-id="history-product"
          :items="productOptions"
          placeholder="Buscar producto"
          @pick="product = $event"
        />
      </div>
      <!-- A todo el ancho: el buscador de cliente necesita sitio para "Nombre, código (LQ-1234) o email" -->
      <div class="field field--full">
        <span class="muted">Cliente</span>
        <div v-if="customer" class="customer-chip">
          <UserAvatar :avatar="customer.avatar" :name="customer.name" :size="24" />
          <strong>{{ customer.name }}</strong>
          <button class="link-button" type="button" @click="customer = null">Quitar</button>
        </div>
        <CustomerLookup v-else @found="customer = $event" />
      </div>
    </div>
    <button v-if="active" class="link-button clear" type="button" @click="clear">Quitar filtros</button>
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import CustomerLookup from "~/components/CustomerLookup.vue";
import UserAvatar from "~/components/UserAvatar.vue";
import FuzzyCombobox, { type ComboItem } from "~/components/FuzzyCombobox.vue";
import { useStoreTime } from "~/composables/useStoreTime";
import { PAYMENT_LABELS, type CustomerMatch, type HistoryFilter, type PaymentMethod } from "~/composables/useStaffOrders";
import { TABLES } from "~/composables/useTables";

const emit = defineEmits<{ (e: "change", filter: HistoryFilter): void }>();

// Las mismas cuentas activas que la pantalla de entrada (consulta publica: nombre y avatar).
const STAFF_OPTIONS = gql`
  query HistoryStaffOptions {
    staffLoginOptions {
      id
      name
    }
  }
`;
const { result } = useQuery<{ staffLoginOptions: { id: string; name: string }[] }>(STAFF_OPTIONS);
const staffOptions = computed(() => result.value?.staffLoginOptions ?? []);

// La carta, tambien lo no disponible (puede haberse vendido antes), por categorias.
const PRODUCT_OPTIONS = gql`
  query HistoryProductOptions {
    menu {
      id
      name
      items(includeUnavailable: true) {
        id
        name
      }
    }
  }
`;
type ProductGroup = { id: string; name: string; items: { id: string; name: string }[] };
const { result: productsResult } = useQuery<{ menu: ProductGroup[] }>(PRODUCT_OPTIONS);
// Cada producto con su categoria al lado (hay nombres parecidos en categorias distintas).
const productOptions = computed<ComboItem[]>(() =>
  (productsResult.value?.menu ?? []).flatMap((c) => c.items.map((i) => ({ id: i.id, name: i.name, hint: c.name })))
);

const { fromStoreInput } = useStoreTime();
const from = ref("");
const to = ref("");
const staffId = ref("");
const customer = ref<CustomerMatch | null>(null);
const place = ref("");
const paymentMethod = ref("");
const product = ref<ComboItem | null>(null);
// Lo que se escribe en el buscador mientras no se elige ninguno.
const productText = ref("");
const menuItemId = computed(() => product.value?.id ?? "");
watch(product, () => (productText.value = ""));

// Las mesas y la barra, para llevar y los pedidos web para recoger (sin mesa).
const PLACE_OPTIONS = [...TABLES, { id: "LLEVAR", label: "Para llevar" }, { id: "WEB", label: "Web (recoger)" }];
// Todos los metodos, tambien tarjeta (hay pedidos antiguos cobrados con ella), y "sin metodo".
const METHOD_OPTIONS = [
  ...(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).map((id) => ({ id, label: PAYMENT_LABELS[id] })),
  { id: "SIN_METODO", label: "Sin método" },
];

const active = computed(() => !!(from.value || to.value || staffId.value || customer.value || place.value || paymentMethod.value || menuItemId.value));

/** "YYYY-MM-DD" del dia siguiente (el filtro "hasta" incluye todo ese dia). */
function nextDay(date: string) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

// Los dias son de la tienda: medianoche en su zona horaria, no en la del navegador.
watch([from, to, staffId, customer, place, paymentMethod, menuItemId], () => {
  emit("change", {
    from: from.value ? fromStoreInput(`${from.value}T00:00`).toISOString() : null,
    to: to.value ? fromStoreInput(`${nextDay(to.value)}T00:00`).toISOString() : null,
    staffId: staffId.value || null,
    customerId: customer.value?.id ?? null,
    place: place.value || null,
    paymentMethod: paymentMethod.value || null,
    menuItemId: menuItemId.value || null,
  });
});

function clear() {
  from.value = "";
  to.value = "";
  staffId.value = "";
  customer.value = null;
  place.value = "";
  paymentMethod.value = "";
  product.value = null;
}
</script>

<style scoped>
.history-filters { display: flex; flex-direction: column; gap: 10px; }
.filters-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 12px; align-items: start; }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.field--full { grid-column: 1 / -1; }
.field input, .field select {
  width: 100%;
  padding: 9px 10px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  background: var(--surface);
  color: var(--text);
  font-size: 15px;
  font-family: inherit;
}
.customer-chip { display: flex; align-items: center; gap: 8px; min-height: 40px; }
.customer-chip strong { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.link-button { border: none; background: none; padding: 2px 0; color: var(--accent); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }
.clear { align-self: flex-start; }
</style>
