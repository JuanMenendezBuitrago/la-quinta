<template>
  <!-- Gestion viendo el panel como barra (menu de la cuenta): se recuerda siempre a la vista, y al
       tocarlo se vuelve a gestion. Lo que se hace mientras tanto es real, con los permisos de barra. -->
  <button type="button" class="view-as-notice" :disabled="busy" title="Estás viendo el panel como barra. Toca para volver a gestión"
    aria-label="Viendo como barra: volver a gestión" @click="back">
    <Eye :size="15" :stroke-width="1.9" aria-hidden="true" />
    <span class="label">Viendo como barra</span>
    <X :size="14" :stroke-width="2.2" aria-hidden="true" />
  </button>
</template>

<script setup lang="ts">
import { Eye, X } from "lucide-vue-next";
import { useStaffAuth } from "~/composables/useAuth";

const { setViewAs } = useStaffAuth();
const busy = ref(false);
async function back() {
  if (busy.value) return;
  busy.value = true;
  try {
    await setViewAs(null);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.view-as-notice {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
  padding: 4px 10px;
  border: 1px solid var(--accent);
  border-radius: 100px;
  background: color-mix(in srgb, var(--accent) 14%, transparent);
  color: var(--accent);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.view-as-notice:hover { background: color-mix(in srgb, var(--accent) 24%, transparent); }
/* Movil: solo los iconos, para no apretar la barra */
@media (max-width: 640px) {
  .view-as-notice { padding: 6px; }
  .label { display: none; }
}
</style>
