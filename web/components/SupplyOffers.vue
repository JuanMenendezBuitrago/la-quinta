<template>
  <!-- Quien vende un insumo, del mas barato al mas caro por unidad, y cual fija su coste. -->
  <div v-if="offers.length" class="offers">
    <h3>Proveedores</h3>
    <ul>
      <li v-for="o in offers" :key="o.price.id">
        <span class="who">
          <strong>{{ o.supplierName }}</strong>
          <span class="muted"> · {{ formatCop(o.price.priceCents) }} por {{ formatQty(o.price.packQty, supply.unit) }}</span>
        </span>
        <span class="tabular-nums">{{ formatUnitCost(o.price.priceCents / o.price.packQty, supply.unit) }}</span>
        <span v-if="o.price.main" class="main">Habitual</span>
        <button v-else class="button secondary small" type="button" :disabled="saving" :aria-label="`Usar el precio de ${o.supplierName}`" @click="use(o)">Usar este</button>
      </li>
    </ul>
    <p class="muted hint">
      {{ supply.supplierPriceId ? "El coste sale del proveedor habitual. Su precio se cambia en Proveedores." : "Ninguno es el habitual: se usa el precio puesto a mano." }}
    </p>
    <p v-if="error" class="error">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { formatCop, formatQty, formatUnitCost, LINK_SUPPLIER_PRICE, useRefreshCostAlerts, type Supply } from "~/composables/useInventory";

interface Offer {
  supplierId: string;
  supplierName: string;
  price: { id: string; priceCents: number; packQty: number; main: boolean };
}
const props = defineProps<{ supply: Supply }>();

const { result, refetch } = useQuery<{ supplyOffers: Offer[] }>(
  gql`query SupplyOffers($supplyId: ID!) { supplyOffers(supplyId: $supplyId) { supplierId supplierName price { id priceCents packQty main } } }`,
  () => ({ supplyId: props.supply.id }),
  { fetchPolicy: "cache-and-network" }
);
const offers = computed(() => result.value?.supplyOffers ?? []);

const saving = ref(false);
const error = ref("");
const { mutate: link } = useMutation(LINK_SUPPLIER_PRICE, { refetchQueries: ["Supplies"], awaitRefetchQueries: true });
const refreshCostAlerts = useRefreshCostAlerts();
async function use(o: Offer) {
  saving.value = true;
  error.value = "";
  try {
    await link({ supplierId: o.supplierId, priceId: o.price.id, supplyId: props.supply.id, packQty: o.price.packQty, main: true });
    refreshCostAlerts();
    await refetch();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo cambiar";
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.offers { display: flex; flex-direction: column; gap: 6px; }
h3 { margin: 0; font-size: 14px; }
ul { list-style: none; margin: 0; padding: 0; }
li { display: grid; grid-template-columns: minmax(0, 1fr) auto 96px; align-items: center; gap: 10px; min-height: 42px; border-bottom: 1px solid var(--border); font-size: 14px; }
.main { justify-self: end; padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--on-accent-soft); font-size: 13px; font-weight: 700; }
.button.small { justify-self: end; min-height: 32px; padding: 4px 10px; font-size: 13px; white-space: nowrap; }
.hint { margin: 0; font-size: 13px; }
.error { margin: 0; color: var(--danger); }
</style>
