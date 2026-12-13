<template>
  <!-- «Va bien con»: una fila de botones que añaden el producto con un toque. Sin sugerencias, nada. -->
  <div v-if="suggestions.length" class="pairings" role="group" aria-label="Va bien con">
    <span class="pairings-label">
      <Sparkles :size="15" :stroke-width="1.8" aria-hidden="true" />
      Va bien con
    </span>
    <button
      v-for="item in suggestions"
      :key="item.id"
      type="button"
      class="pairing"
      :aria-label="`Añadir ${item.name} (${formatPrice(priceNow(item))})`"
      @click="emit('add', item)"
    >
      <Plus :size="14" :stroke-width="2" aria-hidden="true" />
      <span class="pairing-name">{{ item.name }}</span>
      <span class="pairing-price">{{ shortPrice(priceNow(item)) }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { Plus, Sparkles } from "lucide-vue-next";
import { pairingSuggestions, priceNow, shortPrice, type MenuCategory, type MenuItem } from "~/composables/useMenu";

const props = withDefaults(defineProps<{ menu: MenuCategory[]; lines: { menuItemId: string }[]; max?: number }>(), { max: 3 });
const emit = defineEmits<{ add: [item: MenuItem] }>();

const suggestions = computed(() => pairingSuggestions(props.menu, props.lines, props.max));

function formatPrice(pesos: number) {
  return pesos.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
/* Una sola fila (en la tablet el ticket no crece hacia abajo): lo que no cabe se desliza de lado */
.pairings { display: flex; align-items: center; gap: 6px; overflow-x: auto; scrollbar-width: thin; padding-bottom: 2px; }
.pairings-label { flex: none; display: inline-flex; align-items: center; gap: 4px; color: var(--accent); font-size: 13px; font-weight: 600; margin-right: 2px; }
.pairing {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  padding: 4px 10px 4px 8px;
  border: 1px dashed var(--accent);
  border-radius: 999px;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
  flex: none;
  white-space: nowrap;
}
.pairing:hover { background: var(--accent-soft); }
.pairing-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pairing-price { color: var(--text-muted); font-variant-numeric: tabular-nums; }
</style>
