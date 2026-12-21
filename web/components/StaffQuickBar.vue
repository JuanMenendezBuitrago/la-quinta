<template>
  <!-- Acceso rapido del personal, en todas las pantallas: lo que mas se usa durante el turno. El
       resto de secciones sigue en el menu (StaffNav). -->
  <nav class="quickbar" aria-label="Acceso rápido">
    <button
      v-for="action in actions"
      :key="action.id"
      type="button"
      class="quick"
      :class="{ current: action.current, primary: action.primary }"
      :aria-current="action.current ? 'page' : undefined"
      :aria-label="action.primary ? action.label : undefined"
      :title="action.primary ? action.label : undefined"
      @click="action.go()"
    >
      <span class="quick-icon">
        <component :is="action.icon" :size="action.primary ? 30 : 20" :stroke-width="1.8" />
        <span v-if="action.badge" class="badge" :class="{ danger: action.danger }">{{ action.badge }}</span>
      </span>
      <!-- La accion central va solo con icono (su nombre, en aria-label) -->
      <span v-if="!action.primary" class="quick-label">{{ action.label }}</span>
    </button>
  </nav>
  <!-- Hueco al final de la pagina para que la barra fija no tape el pie ni la ultima tarjeta -->
  <div class="quickbar-spacer" aria-hidden="true" />
  <MenuQrDialog ref="qrDialog" />
</template>

<script setup lang="ts">
import type { Component } from "vue";
import { Calculator, ClipboardList, History, Package, QrCode, ShoppingCart, SquarePen, Users } from "lucide-vue-next";
import MenuQrDialog from "~/components/MenuQrDialog.vue";
import { useInventoryView } from "~/composables/useInventory";
import { goToSection, useShownStaffBadges, useStaffSection, useVisibleSections, type StaffSectionId } from "~/composables/useStaffSections";

interface QuickAction {
  id: string;
  label: string;
  icon: Component;
  go: () => unknown;
  current?: boolean;
  primary?: boolean;
  badge?: number;
  danger?: boolean;
}

const visibleSections = useVisibleSections();
const section = useStaffSection();
const badges = useShownStaffBadges();
const inventoryView = useInventoryView();
const qrDialog = ref<InstanceType<typeof MenuQrDialog> | null>(null);

// Cambiar de seccion solo cambia la query (?s=...): sin esto se quedaria el scroll de la anterior,
// p. ej. al fondo de la cola.
async function goToSectionTop(id: StaffSectionId) {
  await goToSection(id);
  window.scrollTo({ top: 0 });
}

const actions = computed<QuickAction[]>(() => {
  const visible = new Set<StaffSectionId>(visibleSections.value.map((s) => s.id));
  const sectionAction = (id: StaffSectionId, label: string, icon: Component, extra: Partial<QuickAction> = {}) =>
    visible.has(id) ? [{ id, label, icon, go: () => goToSectionTop(id), current: section.value === id, ...extra }] : [];
  return [
    // Sin cola (se pide y se cobra en caja a la vez), su hueco es para Clientes: asi "Tomar
    // pedido" sigue en el centro.
    ...(visible.has("cola")
      ? sectionAction("cola", "Cola", ClipboardList, { badge: badges.value.cola })
      : sectionAction("clientes", "Clientes", Users)),
    // Cierre de caja es solo de gestion: en su hueco, barra tiene la lista de la compra (y "Tomar
    // pedido" sigue en el centro).
    ...(visible.has("caja")
      ? sectionAction("caja", "Cierre de caja", Calculator)
      : sectionAction("inventario", "Lista de la compra", ShoppingCart, {
          id: "compra",
          go: () => {
            inventoryView.value = "compra";
            return goToSectionTop("inventario");
          },
          current: section.value === "inventario" && inventoryView.value === "compra",
        })),
    ...sectionAction("tomar", "Tomar pedido", SquarePen, { primary: true }),
    ...sectionAction("historial", "Historial", History),
    // Barra: en el hueco de "Inventario" (lo sigue teniendo en el menu), el QR de la carta para
    // enseñarselo al cliente (web, Instagram y wifi, en un carrusel). Gestion mantiene Inventario.
    ...(visible.has("caja")
      ? sectionAction("inventario", "Inventario", Package, { badge: badges.value.inventario, danger: true })
      : [{ id: "qr", label: "QR", icon: QrCode, go: () => qrDialog.value?.open() }]),
  ];
});
</script>

<style>
/* Alto de la barra: las otras barras fijas del panel (p. ej. "Ver ticket") se colocan encima */
body:has(.quickbar) { --quickbar-height: calc(64px + env(safe-area-inset-bottom)); }
</style>

<style scoped>
.quickbar {
  position: fixed;
  left: var(--sidebar-w, 0px); /* tablet en horizontal: empieza donde acaba el menu lateral */
  right: 0;
  bottom: 0;
  transform: translateY(var(--viewport-bottom-gap, 0px)); /* plugins/viewport-bottom.client.ts */
  z-index: 80; /* por debajo de la cabecera (85), que contiene el panel lateral del menu */
  display: grid;
  /* En tablet y escritorio las 5 acciones no se estiran a todo el ancho: quedan centradas */
  grid-template-columns: repeat(5, minmax(0, 120px));
  justify-content: center;
  /* Arriba: si una etiqueta ocupa dos lineas, los iconos siguen alineados */
  align-items: start;
  padding: 6px 4px calc(6px + env(safe-area-inset-bottom));
  background: var(--surface);
  border-top: 1px solid color-mix(in srgb, var(--text) 15%, transparent);
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.06);
}
.quickbar-spacer { height: calc(72px + env(safe-area-inset-bottom)); }

.quick {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-height: 52px;
  padding: 4px 2px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-family: inherit;
  font-size: 11px;
  cursor: pointer;
}
.quick.current { color: var(--accent-strong); font-weight: 700; }
.quick-icon { position: relative; display: inline-flex; }
/* Puede pasar a dos lineas ("Cierre de caja" en movil) en vez de cortarse con "…" */
.quick-label { max-width: 100%; line-height: 1.15; text-align: center; }

/* Tomar pedido: la accion mas repetida, destacada en el centro */
.quick.primary .quick-icon {
  padding: 13px;
  margin-top: -26px;
  border-radius: 999px;
  background: var(--accent-strong);
  color: var(--bg);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}
.quick.primary.current .quick-icon { outline: 2px solid var(--accent-strong); outline-offset: 2px; }

.badge {
  position: absolute;
  top: -6px;
  right: -10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font-size: 10px;
  font-weight: 700;
}
.badge.danger { background: var(--danger); color: var(--on-danger); }
</style>
