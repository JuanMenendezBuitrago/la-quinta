<template>
  <!-- Enlaza un precio de proveedor con el insumo que es: cual, cuanto trae y si fija su coste. -->
  <form class="link-form" @submit.prevent="save" @keydown.esc="emit('close')">
    <p v-if="recheck" class="muted note">Ha cambiado la presentación: comprueba cuánto trae ahora.</p>
    <FuzzyCombobox v-model="name" :items="items" placeholder="Insumo del inventario" aria-label="Insumo del inventario" :maxlength="60" />
    <QtyInput
      v-if="supply"
      :key="supply.id"
      v-model="qty"
      :unit="supply.unit"
      large-unit
      placeholder="Cuánto trae"
      aria-label="Cuánto trae"
    />
    <label v-if="supply" class="main-check">
      <input v-model="main" type="checkbox" />
      <span>Proveedor habitual</span>
    </label>
    <p v-if="effect" class="muted note" aria-live="polite">{{ effect }}</p>
    <div class="actions">
      <button class="button small" type="submit" :disabled="busy || !supply || !qty || qty <= 0">{{ price.supplyId ? "Guardar" : "Enlazar" }}</button>
      <button class="button secondary small" type="button" @click="emit('close')">Cancelar</button>
      <button v-if="price.supplyId" class="button secondary small" type="button" :disabled="busy" @click="emit('unlink')">Quitar enlace</button>
    </div>
  </form>
</template>

<script setup lang="ts">
import FuzzyCombobox, { type ComboItem } from "~/components/FuzzyCombobox.vue";
import QtyInput from "~/components/QtyInput.vue";
import { normalizeText } from "~/composables/useFuzzySearch";
import { formatUnitCost, type Supply } from "~/composables/useInventory";
import { parsePackQty } from "~/utils/supplyLink";

const props = defineProps<{
  price: { product: string; presentation: string | null; priceCents: number; supplyId: string | null; packQty: number | null; main: boolean };
  /** Insumos que se pueden enlazar. */
  supplies: Supply[];
  suggested: Supply | null;
  /** La presentacion acaba de cambiar: lo que trae puede ser otro. */
  recheck?: boolean;
  busy?: boolean;
}>();
const emit = defineEmits<{ save: [link: { supplyId: string; packQty: number; main: boolean }]; unlink: []; close: [] }>();

const items = computed<ComboItem[]>(() => props.supplies.map((s) => ({ id: s.id, name: s.name, hint: s.category })));
const linked = props.supplies.find((s) => s.id === props.price.supplyId) ?? null;
const name = ref((linked ?? props.suggested)?.name ?? "");
const supply = computed(() => props.supplies.find((s) => normalizeText(s.name) === normalizeText(name.value)) ?? null);

const parsed = (s: Supply) => parsePackQty(`${props.price.product} ${props.price.presentation ?? ""}`, s.unit);
const qty = ref<number | null>(null);
const main = ref(false);
watch(
  () => supply.value?.id,
  () => {
    const s = supply.value;
    if (!s) return;
    const same = s.id === props.price.supplyId;
    qty.value = same ? ((props.recheck ? parsed(s) : null) ?? props.price.packQty) : parsed(s);
    // Si nadie fija aun su coste, lo normal es que lo haga este.
    main.value = same ? props.price.main : !s.supplierPriceId;
  },
  { immediate: true }
);

const effect = computed(() => {
  const s = supply.value;
  if (!s || !qty.value || qty.value <= 0) return "";
  const now = formatUnitCost(props.price.priceCents / qty.value, s.unit);
  const before = s.unitCostCents != null ? formatUnitCost(s.unitCostCents, s.unit) : null;
  if (!main.value) return before ? `Sale a ${now}. En las recetas se cuenta a ${before}.` : `Sale a ${now}. Las recetas siguen sin su coste.`;
  if (before && before !== now) return `Sale a ${now}. En las recetas pasa de ${before} a ${now}.`;
  return `Sale a ${now}, y así cuenta en las recetas.`;
});

function save() {
  if (supply.value && qty.value && qty.value > 0) emit("save", { supplyId: supply.value.id, packQty: qty.value, main: main.value });
}
</script>

<style scoped>
.link-form {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px 10px;
  padding: 10px;
  border-radius: 8px;
  background: var(--surface-alt);
}
.note { grid-column: 1 / -1; margin: 0; font-size: 13px; }
.main-check { display: flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
.actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: 8px; }
.button.small { min-height: 32px; padding: 4px 12px; font-size: 13px; }
@media (max-width: 760px) { .link-form { grid-template-columns: minmax(0, 1fr); } }
</style>
