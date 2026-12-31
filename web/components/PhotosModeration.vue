<template>
  <!-- Fotos que envian los clientes de lo que pidieron y las que sube el personal (para sustituir
       las de IA): se aprueban (salen en la ficha del producto; las de clientes suman un sello) o se
       rechazan (se borra la foto). Solo gestion. En la tablet en horizontal, las aprobadas van
       siempre a la vista en una columna a la derecha (y el filtro «Aprobadas» sobra). -->
  <section class="wide-layout">
    <div class="wide-main">
      <div class="filters" role="group" aria-label="Estado de las fotos">
        <button
          v-for="s in shownStatuses"
          :key="s.id"
          type="button"
          class="chip"
          :class="{ active: status === s.id }"
          :aria-pressed="status === s.id"
          @click="status = s.id"
        >
          {{ s.label }}<template v-if="s.id === 'PENDIENTE' && pendingCount"> ({{ pendingCount }})</template>
        </button>
      </div>
      <p class="muted intro">
        Al aprobar una foto sale en la ficha del producto con el nombre e inicial del cliente («Foto de Ana T.»), y el cliente
        suma un sello (uno por producto y pedido<template v-if="maxPhotoStamps !== null">, y como mucho {{ maxPhotoStamps }} por tarjeta</template>; si ya tiene la tarjeta llena<template v-if="maxPhotoStamps !== null"> o el tope de fotos</template>, se publica sin sello). Las del personal salen como «Foto de La Quinta» y no dan sellos: son las que
        sustituyen a las fotos hechas con IA, así que lo normal es usarlas como principal. Rechazarla o retirarla la quita de la carta, pero no la borra: quien la envió la sigue viendo en sus fotos enviadas, con el motivo, y solo esa persona puede borrarla. No publiques fotos en las que se reconozca a otras personas.
        «Usar como principal» reemplaza la imagen del producto en la carta; si después se cambia en Carta, vale la última.
        Un vídeo se puede mostrar en movimiento en la carta: corto, sin sonido y como mucho en 4 productos a la vez, para no gastar los datos de los clientes.
      </p>

      <p v-if="message" class="muted notice" :class="{ error: messageIsError }" role="status">{{ message }}</p>
      <p v-if="loading && !photos.length" class="muted">Cargando…</p>
      <EmptyState v-else-if="!photos.length" :icon="Camera" :title="EMPTY_TITLES[status]" />

      <div class="photo-grid">
        <PhotoReviewCard
          v-for="p in photos"
          :key="p.id"
          :photo="p"
          :busy="busyId === p.id"
          @approve="(asMain) => moderate(p, true, asMain)"
          @reject="(reason) => moderate(p, false, false, reason)"
          @remove-tile="removeTile(p)"
        />
      </div>

      <button v-if="photos.length < total" class="button secondary more" type="button" :disabled="loading" @click="main.load(true)">Ver más</button>
    </div>

    <!-- Tablet en horizontal: las aprobadas, en mosaico por filas (la mas reciente arriba a la izquierda) -->
    <aside v-if="isWide" class="wide-aside wide-aside--sticky" aria-labelledby="approved-title">
      <h2 id="approved-title" class="approved-title">Aprobadas<template v-if="approvedTotal"> ({{ approvedTotal }})</template></h2>
      <p v-if="approvedLoading && !approvedPhotos.length" class="muted">Cargando…</p>
      <EmptyState v-else-if="!approvedPhotos.length" :icon="Camera" :title="EMPTY_TITLES.APROBADA" />
      <div ref="approvedGrid" class="approved-grid">
        <PhotoReviewCard
          v-for="p in approvedPhotos"
          :key="p.id"
          class="approved-card"
          :photo="p"
          :busy="busyId === p.id"
          @approve="(asMain) => moderate(p, true, asMain)"
          @reject="(reason) => moderate(p, false, false, reason)"
          @remove-tile="removeTile(p)"
        />
      </div>
      <button v-if="approvedPhotos.length < approvedTotal" class="button secondary more" type="button" :disabled="approvedLoading" @click="approved.load(true)">Ver más</button>
    </aside>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Camera } from "lucide-vue-next";
import EmptyState from "~/components/EmptyState.vue";
import PhotoReviewCard, { type PhotoStatus, type StaffPhoto } from "~/components/PhotoReviewCard.vue";
import { useMasonry } from "~/composables/useMasonry";
import { usePendingPhotosCount } from "~/composables/useStaffSections";
import { useMaxPhotoStamps } from "~/composables/useSiteSettings";

const STATUSES: { id: PhotoStatus; label: string }[] = [
  { id: "PENDIENTE", label: "Pendientes" },
  { id: "APROBADA", label: "Aprobadas" },
  { id: "RECHAZADA", label: "Rechazadas" },
];
const EMPTY_TITLES: Record<PhotoStatus, string> = {
  PENDIENTE: "No hay fotos pendientes de revisar",
  APROBADA: "Todavía no hay fotos aprobadas",
  RECHAZADA: "No hay fotos rechazadas",
};
const PAGE_SIZE = 24;
const PHOTO_FIELDS = `id url mediaType posterUrl menuItemName orderCode fromStaff customerName customerCode status rejectReason usedAsMain reviewedByName createdAt`;

const PHOTOS_QUERY = gql`
  query ProductPhotosForReview($status: ProductPhotoStatus!, $limit: Int, $offset: Int) {
    productPhotosForReview(status: $status, limit: $limit, offset: $offset) { total items { ${PHOTO_FIELDS} } }
    pendingProductPhotosCount
  }
`;
const MODERATE = gql`
  mutation ModerateProductPhoto($id: ID!, $approve: Boolean!, $reason: String, $setAsMain: Boolean) {
    moderateProductPhoto(id: $id, approve: $approve, reason: $reason, setAsMain: $setAsMain) { ${PHOTO_FIELDS} }
  }
`;

const REMOVE_TILE_VIDEO = gql`
  mutation RemoveTileVideo($id: ID!) {
    removeTileVideo(id: $id)
  }
`;

const status = ref<PhotoStatus>("PENDIENTE");
// Compartido con el contador del menu del panel (lo actualiza tambien al moderar).
const pendingCount = usePendingPhotosCount();
const maxPhotoStamps = useMaxPhotoStamps();
const busyId = ref("");
const message = ref("");
const messageIsError = ref(false);

/** Una lista paginada de fotos por estado: la del filtro y, en la tablet, la de aprobadas. */
function usePhotoList(statusOf: () => PhotoStatus) {
  const photos = ref<StaffPhoto[]>([]);
  const total = ref(0);
  const loading = ref(false);
  let lastRequest = 0;
  async function load(append = false) {
    const request = ++lastRequest;
    loading.value = true;
    try {
      const { data } = await useNuxtApp().$apollo.defaultClient.query({
        query: PHOTOS_QUERY,
        variables: { status: statusOf(), limit: PAGE_SIZE, offset: append ? photos.value.length : 0 },
        fetchPolicy: "network-only",
      });
      if (request !== lastRequest) return; // ya se pidio otra cosa (cambio de filtro)
      const page = data.productPhotosForReview;
      photos.value = append ? [...photos.value, ...page.items] : page.items;
      total.value = page.total;
      pendingCount.value = data.pendingProductPhotosCount;
    } catch (err: any) {
      if (request !== lastRequest) return;
      message.value = err?.message ?? "No se pudieron cargar las fotos";
      messageIsError.value = true;
    } finally {
      if (request === lastRequest) loading.value = false;
    }
  }
  return { photos, total, loading, load };
}
const main = usePhotoList(() => status.value);
const { photos, total, loading } = main;
const approved = usePhotoList(() => "APROBADA");
const { photos: approvedPhotos, total: approvedTotal, loading: approvedLoading } = approved;

const approvedGrid = ref<HTMLElement | null>(null);
useMasonry(approvedGrid);

// Tablet en horizontal (el mismo corte que .wide-layout): aprobadas en su columna.
const WIDE_QUERY = "(min-width: 1000px) and (orientation: landscape)";
const isWide = ref(false);
let wideMedia: MediaQueryList | null = null;
const shownStatuses = computed(() => (isWide.value ? STATUSES.filter((s) => s.id !== "APROBADA") : STATUSES));
function onWideChange() {
  isWide.value = !!wideMedia?.matches;
  if (!isWide.value) return;
  approved.load();
  if (status.value === "APROBADA") status.value = "PENDIENTE";
}
onMounted(() => {
  wideMedia = window.matchMedia(WIDE_QUERY);
  onWideChange();
  wideMedia.addEventListener("change", onWideChange);
  main.load();
});
onBeforeUnmount(() => wideMedia?.removeEventListener("change", onWideChange));

watch(status, () => {
  message.value = "";
  main.load();
});

async function moderate(p: StaffPhoto, approve: boolean, setAsMain = false, reason = "") {
  busyId.value = p.id;
  message.value = "";
  try {
    const { mutate } = useMutation(MODERATE);
    await mutate({ id: p.id, approve, reason: approve ? null : reason || null, setAsMain });
    message.value = !approve
      ? `Foto de ${p.menuItemName} ${p.status === "APROBADA" ? "retirada de la carta" : "rechazada"}.`
      : setAsMain
        ? p.mediaType === "VIDEO" ? `El vídeo de ${p.menuItemName} ya se ve en la carta.` : `Foto aprobada y puesta como foto principal de ${p.menuItemName}.`
        : `Foto de ${p.menuItemName} aprobada.`;
    messageIsError.value = false;
    await Promise.all([main.load(), isWide.value ? approved.load() : null]);
  } catch (err: any) {
    message.value = err?.message ?? "No se pudo guardar";
    messageIsError.value = true;
  } finally {
    busyId.value = "";
  }
}

async function removeTile(p: StaffPhoto) {
  busyId.value = p.id;
  message.value = "";
  try {
    await useMutation(REMOVE_TILE_VIDEO).mutate({ id: p.id });
    message.value = `El vídeo de ${p.menuItemName} ya solo sale en su ficha.`;
    messageIsError.value = false;
    await Promise.all([main.load(), isWide.value ? approved.load() : null]);
  } catch (err: any) {
    message.value = err?.message ?? "No se pudo quitar";
    messageIsError.value = true;
  } finally {
    busyId.value = "";
  }
}
</script>

<style scoped>
.filters { display: flex; gap: 8px; flex-wrap: wrap; }
/* Como los filtros de Opiniones (ReviewsAdmin.vue) */
.chip {
  border: 1px solid var(--field-border);
  background: transparent;
  color: var(--text);
  border-radius: 999px;
  padding: 6px 14px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.chip.active { background: var(--accent); border-color: var(--accent); color: var(--bg); font-weight: 600; }
.intro, .notice { margin: 0; }
.notice { color: var(--accent); }
.notice.error { color: var(--danger); }
/* Mosaico tipo masonry: columnas de ~240px y cada foto con su proporcion real, sin recortar. */
.photo-grid { columns: 240px; column-gap: 14px; }
.photo-grid > * { break-inside: avoid; margin-bottom: 14px; }
/* Aprobadas: masonry con grid, como el muro de «Mis fotos de productos» (ver useMasonry) */
.approved-title { margin: 0; text-transform: uppercase; }
.approved-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(150px, 100%), 1fr));
  grid-auto-rows: 4px;
  column-gap: 12px;
  row-gap: 0;
  align-items: start;
}
@supports (grid-template-rows: masonry) {
  .approved-grid { grid-template-rows: masonry; grid-auto-rows: auto; row-gap: 12px; }
}
/* Poco relleno: en un muro manda la foto */
.approved-card { padding: 8px 8px 10px; }
.more { align-self: center; }
</style>
