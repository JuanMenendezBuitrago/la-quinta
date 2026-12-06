<template>
  <span class="food-cost" :data-level="level" :title="title">{{ pct == null ? "—" : `${Math.round(pct)} %` }}</span>
</template>

<script setup lang="ts">
import { FOOD_COST_OK, FOOD_COST_WARN, foodCostLevel } from "~/composables/useInventory";

// Food cost (coste de materia prima / precio), en color: verde hasta 30 %, ambar hasta 40 %, rojo mas.
const props = defineProps<{ pct: number | null; incomplete?: boolean }>();
const level = computed(() => foodCostLevel(props.pct));
const title = computed(() => {
  if (props.pct == null) return "Sin coste";
  const base = `Coste de materia prima: ${Math.round(props.pct)} % del precio (bien hasta ${FOOD_COST_OK} %, vigilar hasta ${FOOD_COST_WARN} %)`;
  return props.incomplete ? `${base}. Incompleto: hay insumos sin precio.` : base;
});
</script>

<style scoped>
.food-cost {
  display: inline-block;
  min-width: 44px;
  padding: 2px 8px;
  border-radius: 999px;
  border: 1px solid currentColor;
  font-size: 12.5px;
  font-weight: 600;
  text-align: center;
  white-space: nowrap;
  flex-shrink: 0;
}
.food-cost[data-level="ok"] { color: var(--accent); }
.food-cost[data-level="warn"] { color: #e0b252; }
.food-cost[data-level="high"] { color: var(--danger); }
.food-cost[data-level="none"] { color: var(--text-muted); border-style: dashed; }
</style>
