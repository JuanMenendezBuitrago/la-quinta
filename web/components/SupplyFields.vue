<template>
  <div class="supply-fields">
    <label class="field">
      <span class="muted">Nombre</span>
      <input :value="modelValue.name" type="text" maxlength="60" placeholder="Ej. Café en grano Finca X" @input="set('name', ($event.target as HTMLInputElement).value)" />
    </label>
    <label class="field">
      <span class="muted">Categoría</span>
      <input
        :value="modelValue.category"
        type="text"
        maxlength="40"
        list="supply-categories"
        placeholder="Ej. Café, Lácteos, Desechables"
        @input="set('category', ($event.target as HTMLInputElement).value)"
      />
      <datalist id="supply-categories">
        <option v-for="c in categories" :key="c" :value="c" />
      </datalist>
    </label>
    <label class="field">
      <span class="muted">Se mide en</span>
      <select :value="modelValue.unit" @change="set('unit', ($event.target as HTMLSelectElement).value as SupplyUnit)">
        <option v-for="(label, unit) in UNIT_LABELS" :key="unit" :value="unit">{{ label }}</option>
      </select>
    </label>
    <label class="field">
      <span class="muted">Avisar cuando queden (mínimo)</span>
      <QtyInput :key="modelValue.unit" :model-value="modelValue.minStock" :unit="modelValue.unit" aria-label="Stock mínimo" @update:model-value="set('minStock', $event)" />
    </label>
    <!-- Precio de referencia, para el coste de las recetas: lo que cuesta un paquete y lo que trae.
         En una elaboracion no: su coste sale de sus ingredientes (el padre lo muestra). -->
    <template v-if="!hidePrice">
    <label class="field">
      <span class="muted">Precio de compra (COP, opcional)</span>
      <input
        :value="modelValue.packPriceCents ?? ''"
        type="number"
        min="0"
        step="50"
        inputmode="numeric"
        placeholder="Ej. 45000"
        @input="setPrice(($event.target as HTMLInputElement).value)"
      />
    </label>
    <label class="field">
      <span class="muted">Por (cantidad del paquete)</span>
      <QtyInput
        :key="`pack-${modelValue.unit}`"
        :model-value="modelValue.packQty"
        :unit="modelValue.unit"
        large-unit
        placeholder="Ej. 1 kg"
        aria-label="Cantidad del paquete"
        @update:model-value="set('packQty', $event)"
      />
    </label>
    <p class="muted price-hint">
      <template v-if="unitCost != null">= {{ formatUnitCost(unitCost, modelValue.unit) }}<template v-if="updatedText"> · actualizado {{ updatedText }}</template></template>
      <template v-else>Pon el precio de un paquete y lo que trae (p. ej. 45.000 por 1 kg) para calcular el coste de las recetas.</template>
    </p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { formatUnitCost, UNIT_LABELS, type SupplyForm, type SupplyUnit } from "~/composables/useInventory";
import QtyInput from "~/components/QtyInput.vue";

const props = defineProps<{ modelValue: SupplyForm; categories: string[]; priceUpdatedAt?: string | null; hidePrice?: boolean }>();
const emit = defineEmits<{ (e: "update:modelValue", value: SupplyForm): void }>();

// Copia sincrona del ultimo valor emitido: si cambian dos campos antes de que el padre vuelva a
// pasar la prop (p. ej. autocompletado del navegador), el segundo no pisa al primero.
let latest = props.modelValue;
watch(
  () => props.modelValue,
  (value) => (latest = value)
);

const unitCost = computed(() => {
  const { packPriceCents, packQty } = props.modelValue;
  return packPriceCents != null && packQty ? packPriceCents / packQty : null;
});
const updatedText = computed(() => {
  if (!props.priceUpdatedAt) return "";
  const days = Math.floor((Date.now() - new Date(props.priceUpdatedAt).getTime()) / 86_400_000);
  return days <= 0 ? "hoy" : days === 1 ? "ayer" : `hace ${days} días`;
});

function setPrice(text: string) {
  const value = text.trim() === "" ? null : Math.round(Number(text));
  set("packPriceCents", value != null && Number.isFinite(value) ? value : null);
}

function set<K extends keyof SupplyForm>(key: K, value: SupplyForm[K]) {
  latest = { ...latest, [key]: value };
  emit("update:modelValue", latest);
}
</script>

<style scoped>
.supply-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.price-hint { grid-column: 1 / -1; margin: -4px 0 0; font-size: 13px; }
@media (max-width: 520px) { .supply-fields { grid-template-columns: minmax(0, 1fr); } }
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
input, select {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
  background: var(--bg);
  color: inherit;
}
</style>
