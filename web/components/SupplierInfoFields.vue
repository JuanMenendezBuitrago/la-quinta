<template>
  <!-- Datos de un proveedor, para el alta y la edicion. Escribe en el objeto reactivo que recibe. -->
  <div class="supplier-fields">
    <SegmentedControl v-model="form.kind" class="wide kind" aria-label="Qué vende" :options="KIND_OPTIONS" />
    <label class="field wide"><span class="muted">Nombre</span><input v-model="form.name" required maxlength="120" /></label>
    <label class="field"><span class="muted">Persona de contacto (opcional)</span><input v-model="form.contactName" maxlength="120" autocomplete="off" /></label>
    <label class="field"><span class="muted">Teléfono (opcional)</span><input v-model="form.phone" type="tel" maxlength="40" autocomplete="off" /></label>
    <label class="field wide"><span class="muted">Email (opcional)</span><input v-model="form.email" type="email" maxlength="200" autocomplete="off" /></label>
    <label class="field wide">
      <span class="muted">Notas (opcional)</span>
      <textarea v-model="form.notes" rows="2" maxlength="1000" placeholder="Días de reparto, pedido mínimo, forma de pago…" />
    </label>
  </div>
</template>

<script lang="ts">
import { Layers, Package, Wrench } from "lucide-vue-next";

/** Que vende el proveedor. */
export type SupplierKind = "PRODUCTOS" | "SERVICIOS" | "AMBOS";
export const KIND_OPTIONS = [
  { value: "PRODUCTOS" as const, label: "Productos", icon: Package },
  { value: "SERVICIOS" as const, label: "Servicios", icon: Wrench },
  { value: "AMBOS" as const, label: "Ambos", icon: Layers },
];

export interface SupplierInfoForm {
  name: string;
  kind: SupplierKind;
  contactName: string;
  phone: string;
  email: string;
  notes: string;
}
</script>

<script setup lang="ts">
import SegmentedControl from "~/components/SegmentedControl.vue";

defineProps<{ form: SupplierInfoForm }>();
</script>

<style scoped>
.supplier-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.wide { grid-column: 1 / -1; }
.kind { justify-self: start; }
@media (max-width: 600px) {
  .supplier-fields { grid-template-columns: 1fr; }
  /* Sin iconos, las tres opciones caben en una linea */
  .kind :deep(svg) { display: none; }
}
input, textarea {
  min-width: 0;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 14.5px;
}
textarea { resize: vertical; }
</style>
