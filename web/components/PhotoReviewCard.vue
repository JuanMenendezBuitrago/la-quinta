<template>
  <!-- Tarjeta de una foto o video en la moderacion de gestion (PhotosModeration.vue): la muestra con
       sus datos y las acciones segun su estado. Quien la usa hace la mutacion. -->
  <article class="card photo-card">
    <video
      v-if="photo.url && photo.mediaType === 'VIDEO'"
      class="photo-video"
      :src="resolveImageUrl(photo.url) ?? ''"
      :poster="resolveImageUrl(photo.posterUrl) ?? undefined"
      controls
      playsinline
      preload="none"
      :aria-label="`Vídeo de ${photo.menuItemName}`"
    />
    <a v-else-if="photo.url" :href="resolveImageUrl(photo.url) ?? ''" target="_blank" rel="noopener" class="photo-link" title="Ver a tamaño completo">
      <img :src="resolveImageUrl(photo.url) ?? ''" :alt="`Foto de ${photo.menuItemName}`" loading="lazy" />
    </a>
    <div class="photo-info">
      <strong>{{ photo.menuItemName }}<span v-if="photo.mediaType === 'VIDEO'" class="tag tag--video">Vídeo</span></strong>
      <span class="muted">{{ photo.customerName }}{{ photo.fromStaff ? " · personal" : "" }}{{ photo.customerCode ? ` · ${photo.customerCode}` : "" }}{{ photo.orderCode ? ` · ${photo.orderCode}` : "" }}</span>
      <span class="muted">{{ formatDateTime(photo.createdAt) }}</span>
      <span v-if="photo.usedAsMain" class="tag">{{ photo.mediaType === "VIDEO" ? "En movimiento en la carta" : "Foto principal del producto" }}</span>
      <span v-if="photo.status !== 'PENDIENTE' && photo.reviewedByName" class="muted">
        {{ photo.status === "APROBADA" ? "Aprobada" : "Rechazada" }} por {{ photo.reviewedByName }}{{ photo.rejectReason ? `: ${photo.rejectReason}` : "" }}
      </span>
    </div>

    <!-- Motivo del rechazo (opcional), antes de confirmar -->
    <div v-if="rejecting" class="reject-box">
      <input v-model="rejectReason" type="text" maxlength="200" placeholder="Motivo (opcional), lo verá quien la envió" aria-label="Motivo del rechazo" />
      <div class="actions">
        <button class="button danger-solid" type="button" :disabled="busy" @click="emit('reject', rejectReason.trim())">Rechazar</button>
        <button class="button secondary" type="button" :disabled="busy" @click="rejecting = false">Volver</button>
      </div>
    </div>
    <div v-else class="actions">
      <template v-if="photo.status === 'PENDIENTE'">
        <button class="button" type="button" :disabled="busy" @click="emit('approve', false)">Aprobar</button>
        <button class="button secondary" type="button" :disabled="busy" @click="emit('approve', true)">{{ photo.mediaType === "VIDEO" ? "Aprobar y mostrar en la carta" : "Aprobar y usar como principal" }}</button>
      </template>
      <button v-else-if="photo.status === 'APROBADA' && !photo.usedAsMain" class="button secondary" type="button" :disabled="busy" @click="emit('approve', true)">
        {{ photo.mediaType === "VIDEO" ? "Mostrar en la carta" : "Usar como principal" }}
      </button>
      <button v-else-if="photo.status === 'APROBADA' && photo.mediaType === 'VIDEO'" class="button secondary" type="button" :disabled="busy" @click="emit('removeTile')">
        Dejar solo en la ficha
      </button>
      <button v-if="photo.status !== 'RECHAZADA'" class="button secondary cancel" type="button" :disabled="busy" @click="startReject">
        {{ photo.status === "APROBADA" ? "Retirar de la carta" : "Rechazar" }}
      </button>
    </div>
  </article>
</template>

<script lang="ts">
export type PhotoStatus = "PENDIENTE" | "APROBADA" | "RECHAZADA";
export interface StaffPhoto {
  id: string;
  url: string | null;
  mediaType: "FOTO" | "VIDEO";
  posterUrl: string | null;
  menuItemName: string;
  orderCode: string | null;
  fromStaff: boolean;
  customerName: string;
  customerCode: string | null;
  status: PhotoStatus;
  rejectReason: string | null;
  usedAsMain: boolean;
  reviewedByName: string | null;
  createdAt: string;
}
</script>

<script setup lang="ts">
import { useImageUrl } from "~/composables/useImageUrl";

defineProps<{ photo: StaffPhoto; busy: boolean }>();
const emit = defineEmits<{ approve: [setAsMain: boolean]; reject: [reason: string]; removeTile: [] }>();

const { resolveImageUrl } = useImageUrl();
const { formatDateTime } = useStoreTime();

const rejecting = ref(false);
const rejectReason = ref("");
function startReject() {
  rejectReason.value = "";
  rejecting.value = true;
}
</script>

<style scoped>
.photo-card { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.photo-link img { display: block; width: 100%; height: auto; min-height: 100px; border-radius: 8px; background: var(--surface-alt); }
.photo-info { display: flex; flex-direction: column; gap: 2px; font-size: 14px; min-width: 0; overflow-wrap: anywhere; }
.photo-video { display: block; width: 100%; height: auto; min-height: 100px; border-radius: 8px; background: #000; }
.tag { align-self: flex-start; margin-top: 4px; padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--on-accent-soft); font-size: 12px; font-weight: 600; }
.tag--video { margin: 0 0 0 8px; vertical-align: middle; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.reject-box { display: flex; flex-direction: column; gap: 8px; }
</style>
