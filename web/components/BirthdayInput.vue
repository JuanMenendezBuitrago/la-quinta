<template>
  <!-- Dia y mes (sin año), con desplegables. v-model: { month, day } o null mientras falte alguno. -->
  <div class="birthday-input" role="group" :aria-label="label">
    <select v-model.number="day" :aria-label="`${label}: día`" :disabled="disabled">
      <option :value="0" disabled>Día</option>
      <option v-for="d in daysInMonth(month || null)" :key="d" :value="d">{{ d }}</option>
    </select>
    <select v-model.number="month" :aria-label="`${label}: mes`" :disabled="disabled">
      <option :value="0" disabled>Mes</option>
      <option v-for="(name, i) in MONTH_NAMES" :key="name" :value="i + 1">{{ name }}</option>
    </select>
  </div>
</template>

<script setup lang="ts">
import { MONTH_NAMES, daysInMonth, type Birthday } from "~/composables/useBirthday";

const props = withDefaults(defineProps<{ modelValue: Birthday | null; label?: string; disabled?: boolean }>(), {
  label: "Cumpleaños",
  disabled: false,
});
const emit = defineEmits<{ "update:modelValue": [value: Birthday | null] }>();

// 0: sin elegir. Se guardan aparte para poder elegir uno y luego el otro.
const day = ref(props.modelValue?.day ?? 0);
const month = ref(props.modelValue?.month ?? 0);
watch(
  () => props.modelValue,
  (value) => {
    day.value = value?.day ?? 0;
    month.value = value?.month ?? 0;
  }
);
watch([day, month], () => {
  // Un 31 que no existe en el mes elegido pasa al ultimo dia de ese mes.
  if (month.value && day.value > daysInMonth(month.value)) day.value = daysInMonth(month.value);
  const value = day.value && month.value ? { day: day.value, month: month.value } : null;
  if (value?.day !== props.modelValue?.day || value?.month !== props.modelValue?.month) emit("update:modelValue", value);
});
</script>

<style scoped>
.birthday-input { display: flex; gap: 8px; min-width: 0; }
/* width: 0 + flex-grow: en Android un select no se encoge por debajo de su opcion mas larga. */
.birthday-input select {
  width: 0;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 15px;
}
.birthday-input select:first-child { flex: 1 1 0; max-width: 90px; }
.birthday-input select:last-child { flex: 2 1 0; }
</style>
