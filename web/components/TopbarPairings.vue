<template>
  <!-- Panel de la barra superior (movil, Tomar pedido): entra desde la izquierda y aparta el
       contenido de la barra hacia la derecha (ver .topbar.pairings-on en app.vue). -->
  <div
    class="topbar-pairings"
    :class="{ open: !!current }"
    :aria-hidden="!current"
    role="group"
    :aria-label="current ? `Va bien con ${current.forName}` : undefined"
  >
    <template v-if="shown">
      <div class="tp-body">
        <span class="tp-label">
          <Sparkles :size="13" :stroke-width="2" aria-hidden="true" />
          <span class="tp-label-text">Va bien con <strong>{{ shown.forName }}</strong></span>
        </span>
        <div class="tp-chips">
          <button
            v-for="item in shown.items"
            :key="item.id"
            type="button"
            class="tp-chip"
            :tabindex="current ? 0 : -1"
            :aria-label="`Añadir ${item.name}`"
            @click="pick(item)"
          >
            <Plus :size="13" :stroke-width="2.2" aria-hidden="true" />
            <span class="tp-chip-name">{{ item.name }}</span>
            <span class="tp-chip-price">{{ shortPrice(priceNow(item)) }}</span>
          </button>
        </div>
      </div>
      <button type="button" class="tp-close" :tabindex="current ? 0 : -1" aria-label="Cerrar sugerencias" @click="hide">
        <X :size="18" :stroke-width="2" aria-hidden="true" />
      </button>
    </template>
  </div>
</template>

<script setup lang="ts">
import { Plus, Sparkles, X } from "lucide-vue-next";
import { priceNow, shortPrice } from "~/composables/useMenu";
import { useTopbarPairings, type TopbarPairings } from "~/composables/useTopbarPairings";

const { current, hide, pick } = useTopbarPairings();

// Se queda hasta que se elige una, se cierra o se marca otro producto (no se va sola). Lo ultimo
// mostrado sigue pintado mientras sale: si no, se vaciaria antes de deslizarse.
const shown = ref<TopbarPairings | null>(null);
watch(
  current,
  (value) => {
    if (value) shown.value = value;
  },
  { immediate: true }
);

// Al irse a otra seccion se cierra (otros cambios de la URL no la tocan).
const route = useRoute();
watch(() => `${route.path}?${route.query.s ?? ""}`, hide);
</script>

<style scoped>
.topbar-pairings {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px 6px 14px;
  background: var(--bg);
  transform: translateX(-100%);
  visibility: hidden;
  transition: transform 0.28s ease, visibility 0s linear 0.28s;
}
.topbar-pairings.open {
  transform: translateX(0);
  visibility: visible;
  transition: transform 0.28s ease, visibility 0s;
}
.tp-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
.tp-label { display: flex; align-items: center; gap: 5px; color: var(--accent); font-size: 12px; min-width: 0; }
.tp-label-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tp-label strong { color: var(--text); font-weight: 600; }
/* Una fila; lo que no cabe se desliza de lado */
.tp-chips { display: flex; gap: 6px; overflow-x: auto; scrollbar-width: none; }
.tp-chips::-webkit-scrollbar { display: none; }
.tp-chip {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  padding: 4px 10px 4px 8px;
  border: 1px solid var(--accent);
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--text);
  font: inherit;
  font-size: 13px;
  white-space: nowrap;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.tp-chip:active { transform: scale(0.97); }
.tp-chip-price { color: var(--text-muted); font-variant-numeric: tabular-nums; }
.tp-close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
@media (prefers-reduced-motion: reduce) {
  .topbar-pairings, .topbar-pairings.open { transition: none; }
}
</style>
