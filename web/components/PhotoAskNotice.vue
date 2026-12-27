<template>
  <!-- En la carta, tras un pedido entregado: se le pide al cliente la foto de un producto que aun no
       tiene una de verdad (lo elige la API, myPhotoSuggestion). El boton abre el envio con el pedido y
       el producto ya puestos. Cerrado o enviada la foto, no vuelve a salir por ese pedido. -->
  <div v-if="sent || ask" class="photo-ask">
    <div class="photo-ask-bar" role="status">
      <Camera class="photo-ask-icon" :size="20" :stroke-width="1.8" aria-hidden="true" />
      <p v-if="sent" class="photo-ask-text">
        <strong>¡Gracias por tu foto!</strong>
        <span>La revisaremos pronto. Puedes seguirla en <NuxtLink to="/cuenta">Mi cuenta</NuxtLink>.</span>
      </p>
      <p v-else-if="ask" class="photo-ask-text">
        <strong>«{{ ask.menuItemName }}» aún no tiene foto{{ ask.hasImage ? " real" : "" }}</strong>
        <span class="photo-ask-more">¿Nos mandas la tuya? </span><span v-if="ask.givesStamp">Si se publica, +1 sello</span>
      </p>
      <button v-if="!sent" type="button" class="photo-ask-btn" @click="open = true">Hacer foto</button>
      <button type="button" class="photo-ask-close" aria-label="Cerrar aviso" @click="close">
        <X :size="16" :stroke-width="2" aria-hidden="true" />
      </button>
    </div>

    <dialog ref="dialog" class="photo-ask-dialog" tabindex="-1" aria-label="Enviar una foto" @click.self="open = false" @close="open = false">
      <ProductPhotoUpload
        v-if="dialogShown && target"
        :order-id="target.orderId"
        :items="[{ menuItemId: target.menuItemId, name: target.menuItemName }]"
        @sent="onSent"
        @cancel="open = false"
      />
    </dialog>
  </div>
</template>

<script setup lang="ts">
import { Camera, X } from "lucide-vue-next";
import { gql } from "graphql-tag";
import ProductPhotoUpload from "~/components/ProductPhotoUpload.vue";
import { useDialogContent } from "~/composables/useDialogContent";

interface PhotoSuggestion {
  orderId: string;
  menuItemId: string;
  menuItemName: string;
  hasImage: boolean;
  givesStamp: boolean;
}

const { result, refetch } = useQuery<{ myPhotoSuggestion: PhotoSuggestion | null }>(
  gql`
    query MyPhotoSuggestion {
      myPhotoSuggestion {
        orderId
        menuItemId
        menuItemName
        hasImage
        givesStamp
      }
    }
  `,
  null,
  { fetchPolicy: "cache-and-network" }
);
// Con la carta abierta en la mesa, el aviso sale en cuanto se sirve el pedido.
const { onResult: onStatusChanged } = useSubscription(gql`
  subscription PhotoAskOrderStatus {
    orderStatusChanged {
      id
      status
    }
  }
`);
onStatusChanged((r) => {
  if (r.data?.orderStatusChanged?.status === "ENTREGADO") refetch();
});

// En una cookie (y no en localStorage) para que el servidor ya no lo pinte: la carta no da un salto.
const closedOrderId = useCookie<string | null>("lq_photo_ask_closed", { maxAge: 30 * 24 * 60 * 60, sameSite: "lax", path: "/" });
const ask = computed(() => {
  const s = result.value?.myPhotoSuggestion;
  return s && s.orderId !== closedOrderId.value ? s : null;
});

const dialog = ref<HTMLDialogElement | null>(null);
const open = ref(false);
const sent = ref(false);
const dialogShown = useDialogContent(dialog, () => open.value, { focusDialog: true });
// Lo que se pedia al abrir: si entre medias se sirve otro pedido, no cambia bajo la foto elegida.
const target = ref<PhotoSuggestion | null>(null);
watch(open, (value) => value && (target.value = ask.value), { flush: "sync" });

const { client } = useApolloClient();
function onSent() {
  sent.value = true;
  open.value = false;
  if (target.value) closedOrderId.value = target.value.orderId;
  // «Mis fotos» (Mi cuenta) la pide de nuevo, con la recien enviada.
  client.cache.evict({ id: "ROOT_QUERY", fieldName: "myProductPhotos" });
}
function close() {
  if (!sent.value && ask.value) closedOrderId.value = ask.value.orderId;
  sent.value = false;
}
</script>

<style scoped>
.photo-ask-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 8px 0;
  padding: 10px 8px 10px 14px;
  border: 1.5px dashed var(--accent); /* como las casillas sin foto */
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
}
.photo-ask-icon { flex: none; }
.photo-ask-text { flex: 1; min-width: 0; margin: 0; font-size: 13.5px; line-height: 1.35; overflow-wrap: anywhere; }
.photo-ask-text strong { display: block; }
.photo-ask-text a { color: inherit; }
.photo-ask-btn {
  flex: none;
  padding: 8px 14px;
  border: none;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
/* Movil: sin el icono ni la pregunta (ya lo dice el boton), para que el aviso no crezca */
@media (max-width: 639px) {
  .photo-ask-bar { gap: 6px; padding: 8px 4px 8px 12px; }
  .photo-ask-text { font-size: 13px; line-height: 1.3; }
  .photo-ask-bar:has(.photo-ask-btn) .photo-ask-icon, .photo-ask-more { display: none; }
}
.photo-ask-btn:hover { background: var(--accent-strong); }
.photo-ask-close {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.photo-ask-dialog {
  width: min(440px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  padding: 10px 20px 20px;
  border: 1px solid var(--border-strong);
  border-radius: 16px;
  background: var(--surface);
  color: var(--text);
}
.photo-ask-dialog:focus { outline: none; }
.photo-ask-dialog::backdrop { background: rgba(0, 0, 0, 0.6); }
</style>
