<template>
  <section class="inventory">
    <!-- Movil y vertical: pestañas fijas arriba; en pantalla ancha, los chips de siempre -->
    <MobileTabs v-model="activeView" :tabs="views" label="Vistas del inventario" class="inventory-tabs" />
    <nav class="chips" aria-label="Vistas del inventario">
      <button
        v-for="view in views"
        :key="view.id"
        type="button"
        class="chip"
        :class="{ active: activeView === view.id }"
        @click="activeView = view.id"
      >
        {{ view.label }}
      </button>
    </nav>

    <InventoryStock v-if="activeView === 'stock'" :is-gestion="isGestion" />
    <InventoryShopping v-else-if="activeView === 'compra'" />
    <InventoryCount v-else-if="activeView === 'conteo'" />
    <InventoryRecipes v-else-if="activeView === 'recetas' && isGestion" />
    <InventoryCosts v-else-if="activeView === 'costes' && isGestion" />
  </section>
</template>

<script setup lang="ts">
import { useStaffAuth } from "~/composables/useAuth";
import { useInventoryView, type InventoryView } from "~/composables/useInventory";
import MobileTabs from "~/components/MobileTabs.vue";
import InventoryStock from "~/components/InventoryStock.vue";
import InventoryCount from "~/components/InventoryCount.vue";
import InventoryShopping from "~/components/InventoryShopping.vue";
import InventoryRecipes from "~/components/InventoryRecipes.vue";
import InventoryCosts from "~/components/InventoryCosts.vue";

// Barra registra lo que pasa en el dia a dia (entradas, mermas, ajustes, conteos); Gestion ademas
// da de alta los insumos y define las recetas. La API aplica lo mismo en cada mutacion.
const { staff } = useStaffAuth();
const isGestion = computed(() => staff.value?.role === "gestion");

const views = computed<{ id: InventoryView; label: string }[]>(() => [
  { id: "stock", label: "Stock" },
  { id: "compra", label: "Lista de la compra" },
  { id: "conteo", label: "Conteo" },
  ...(isGestion.value
    ? [
        { id: "recetas" as const, label: "Recetas" },
        { id: "costes" as const, label: "Costes" },
      ]
    : []),
]);
// Compartida con la barra inferior (su boton "Lista de la compra" abre esa vista).
const activeView = useInventoryView();
</script>

<style scoped>
/* Tablet en horizontal con el menu lateral: todo el ancho (--staff-list-max en assets/main.css) */
.inventory { max-width: var(--staff-list-max, 760px); }
.chips { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; margin-bottom: 14px; }
.inventory-tabs { margin-bottom: 24px; }
@media (max-width: 999px), (orientation: portrait) { .chips { display: none; } }
.chip {
  flex-shrink: 0;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  border-radius: 999px;
  padding: 6px 14px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.chip.active { border-color: var(--accent); color: var(--accent); font-weight: 600; }
</style>
