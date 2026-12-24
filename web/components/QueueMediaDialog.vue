<template>
  <!-- Camara de las tarjetas de la cola (en el movil): foto o video de un producto del pedido, sin
       ir a «Fotos de productos». Entra pendiente como alli y gestion lo revisa. Se monta solo
       mientras esta abierto (ver la cola en pages/staff/index.vue). -->
  <dialog ref="dialog" class="media-dialog" aria-labelledby="media-dialog-title" tabindex="-1" @cancel.prevent="close">
    <h2 id="media-dialog-title">Foto o vídeo · {{ order.code }}</h2>
    <p class="muted small">Bien iluminado y sin personas; vídeos de hasta {{ MAX_VIDEO_SECONDS }} segundos. Gestión lo revisa antes de ponerlo en la carta.</p>

    <ul class="product-list">
      <li v-for="p in products" :key="p.id" class="product-row">
        <img v-if="p.imageUrl" :src="resolveImageUrl(p.imageUrl) ?? undefined" alt="" class="thumb" loading="lazy" />
        <span v-else class="thumb thumb--empty"><ImageOff :size="18" :stroke-width="1.6" aria-hidden="true" /></span>
        <div class="product-info">
          <strong>{{ p.name }}</strong>
          <span v-if="p.inMenu" class="badge" :class="{ 'badge--ok': p.hasRealPhoto }">
            {{ p.hasRealPhoto ? "Foto real" : p.imageUrl ? "Foto de IA" : "Sin foto" }}
          </span>
          <span v-else class="badge">Ya no está en la carta</span>
        </div>
        <label v-if="p.inMenu" class="button secondary upload" :class="{ busy: uploadingId === p.id }">
          <input type="file" accept="image/*,video/*" :disabled="!!uploadingId" @change="upload(p, $event)" />
          <Camera :size="16" :stroke-width="1.8" aria-hidden="true" />
          {{ uploadingId === p.id ? (progress != null ? `${progress} %` : "Subiendo…") : "Subir" }}
        </label>
      </li>
    </ul>

    <p v-if="notice" class="notice small" :class="{ error: noticeIsError }" role="status">{{ notice }}</p>
    <button type="button" class="button secondary close" :disabled="!!uploadingId" @click="close">Cerrar</button>
  </dialog>
</template>

<script setup lang="ts">
import { dialogExit } from "~/composables/useDialogContent";
import { Camera, ImageOff } from "lucide-vue-next";
import { MENU_QUERY, type MenuCategory } from "~/composables/useMenu";
import { useImageUrl } from "~/composables/useImageUrl";
import { MAX_VIDEO_SECONDS, useStaffMediaUpload } from "~/composables/useStaffMediaUpload";

const props = defineProps<{ order: { code: string; items: { menuItemId: string; name: string }[] } }>();
const emit = defineEmits<{ close: [] }>();

const { resolveImageUrl } = useImageUrl();
const { uploadingId, progress, uploadFromInput } = useStaffMediaUpload();
// La carta suele estar ya en la cache (tomar pedido): para la miniatura y si ya tiene foto real.
const { result: menuResult } = useQuery<{ menu: MenuCategory[] }>(MENU_QUERY, null, { fetchPolicy: "cache-first" });

// Cada producto una vez (el mismo con opciones distintas sale en varias lineas del pedido).
const products = computed(() => {
  const menu = new Map((menuResult.value?.menu ?? []).flatMap((c) => c.items.map((i) => [i.id, i] as const)));
  const seen = new Set<string>();
  const list: { id: string; name: string; imageUrl: string | null; hasRealPhoto: boolean; inMenu: boolean }[] = [];
  for (const line of props.order.items) {
    if (!line.menuItemId || seen.has(line.menuItemId)) continue;
    seen.add(line.menuItemId);
    const item = menu.get(line.menuItemId);
    // Las bolsas de cafe en grano llevan la foto del cafe (se cambia en «Café en grano»)
    if (item?.coffee) continue;
    list.push({
      id: line.menuItemId,
      name: item?.name ?? line.name,
      imageUrl: item?.imageUrl ?? null,
      hasRealPhoto: !!item?.hasRealPhoto,
      // Hasta que carga la carta se da por buena: la API rechaza los que ya no estan
      inMenu: !menuResult.value || !!item,
    });
  }
  return list;
});

const notice = ref("");
const noticeIsError = ref(false);

async function upload(product: { id: string; name: string }, event: Event) {
  notice.value = "";
  noticeIsError.value = false;
  try {
    const message = await uploadFromInput(product, event);
    if (message) notice.value = message;
  } catch (err: any) {
    notice.value = err?.message ?? "No se pudo subir la foto";
    noticeIsError.value = true;
  }
}

async function close() {
  // Con una subida a medias no se cierra (se perderia el aviso de si llego)
  if (uploadingId.value || !dialog.value?.open) return;
  dialog.value.close();
  await dialogExit(dialog.value);
  emit("close"); // quien lo usa lo desmonta
}

const dialog = ref<HTMLDialogElement | null>(null);
// El foco al propio modal, no al primer boton (en el movil real dejaba un borde azul)
onMounted(() => {
  dialog.value?.showModal();
  dialog.value?.focus();
});
</script>

<style scoped>
.media-dialog {
  width: min(480px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 18px 16px 14px;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
}
.media-dialog[open] { display: flex; flex-direction: column; gap: 10px; }
.media-dialog:focus { outline: none; }
.media-dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
.media-dialog h2 { margin: 0; font-size: 20px; }
.media-dialog p { margin: 0; }
.small { font-size: 13px; }
.product-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; overflow-y: auto; }
.product-row { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; background: var(--surface-alt); }
.thumb { width: 44px; height: 44px; flex-shrink: 0; border-radius: 8px; object-fit: cover; background: var(--surface); }
.thumb--empty { display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
.product-info { flex: 1; min-width: 0; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; overflow-wrap: anywhere; font-size: 15px; }
.badge { padding: 1px 8px; border-radius: 999px; background: var(--surface); color: var(--text-muted); font-size: 12px; font-weight: 600; }
.badge--ok { background: var(--accent-soft); color: var(--on-accent-soft); }
.upload { position: relative; display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; cursor: pointer; min-height: 40px; }
.upload input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.upload:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.upload.busy { opacity: 0.6; pointer-events: none; }
.notice { color: var(--accent); }
.notice.error { color: var(--danger); }
.close { align-self: stretch; min-height: 44px; }
</style>
