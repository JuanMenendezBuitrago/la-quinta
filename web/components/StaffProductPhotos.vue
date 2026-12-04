<template>
  <!-- Apartado de cada persona del personal: fotos reales de los productos para ir sustituyendo las
       generadas con IA. Se reducen en el movil (y pierden el EXIF) antes de subirlas; entran
       pendientes y gestion decide en «Fotos de productos» si las publica o las usa como principal. -->
  <section class="staff-photos">
    <p class="muted intro">
      Las fotos de la carta están hechas con IA y queremos ir cambiándolas por fotos reales. Haz una foto del producto
      (bien iluminado, sin personas) y súbela aquí: gestión la revisa antes de ponerla en la carta.
    </p>

    <div class="toolbar">
      <input v-model="search" type="search" class="search" placeholder="Buscar producto…" aria-label="Buscar producto" />
      <label class="toggle-row">
        <input v-model="onlyMissing" type="checkbox" role="switch" />
        <span>Solo los que no tienen foto real ({{ missingCount }})</span>
      </label>
    </div>

    <p v-if="notice" class="muted notice" :class="{ error: noticeIsError }" role="status">{{ notice }}</p>
    <p v-if="menuLoading && !products.length" class="muted">Cargando la carta…</p>
    <EmptyState
      v-else-if="!shownProducts.length"
      :icon="onlyMissing && !search.trim() ? CheckCircle2 : SearchX"
      :title="onlyMissing && !search.trim() ? 'Todos los productos tienen ya foto real' : 'Ningún producto coincide con la búsqueda'"
    />

    <section v-for="group in shownGroups" :key="group.category" class="category-group">
      <h2 class="category-title">
        {{ group.category }}
        <span class="muted category-count">{{ group.products.length }}</span>
      </h2>
      <ul class="product-list">
        <li v-for="p in group.products" :key="p.id" class="card product-row">
          <img v-if="p.imageUrl" :src="resolveImageUrl(p.imageUrl) ?? undefined" alt="" class="thumb" loading="lazy" />
          <span v-else class="thumb thumb--empty"><ImageOff :size="20" :stroke-width="1.6" aria-hidden="true" /></span>
          <div class="product-info">
            <strong>{{ p.name }}</strong>
            <span class="badges">
              <span v-if="p.hasRealPhoto" class="badge badge--ok">Foto real</span>
              <span v-else-if="p.imageUrl" class="badge">Foto de IA</span>
              <span v-else class="badge">Sin foto</span>
              <span v-if="pendingByItem.get(p.name)" class="badge badge--pending">
                {{ pendingByItem.get(p.name) }} tuya{{ pendingByItem.get(p.name) === 1 ? "" : "s" }} sin revisar
              </span>
            </span>
          </div>
          <label class="button secondary upload" :class="{ busy: uploadingId === p.id }">
            <input
              type="file"
              accept="image/*"
              capture="environment"
              :disabled="!!uploadingId"
              @change="upload(p, $event)"
            />
            <Camera :size="16" :stroke-width="1.8" aria-hidden="true" />
            {{ uploadingId === p.id ? "Subiendo…" : "Subir foto" }}
          </label>
        </li>
      </ul>
    </section>

    <h2 class="sent-title">Fotos que has enviado</h2>
    <p v-if="!sent.length" class="muted">Todavía no has enviado ninguna.</p>
    <div class="sent-grid">
      <article v-for="photo in sent" :key="photo.id" class="card sent-card">
        <img v-if="photo.url" :src="resolveImageUrl(photo.url) ?? undefined" :alt="`Foto de ${photo.menuItemName}`" loading="lazy" />
        <span v-else class="sent-removed muted">Foto borrada</span>
        <div class="sent-info">
          <strong>{{ photo.menuItemName }}</strong>
          <span class="muted small">{{ formatDateTime(photo.createdAt) }}</span>
          <span class="status" :class="`status--${photo.status}`">
            {{ STATUS_LABELS[photo.status] }}{{ photo.rejectReason ? `: ${photo.rejectReason}` : "" }}
          </span>
        </div>
        <button
          v-if="photo.status === 'PENDIENTE'"
          class="button secondary cancel"
          type="button"
          :disabled="withdrawingId === photo.id"
          @click="withdraw(photo)"
        >
          {{ withdrawingId === photo.id ? "Retirando…" : "Retirar" }}
        </button>
      </article>
    </div>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Camera, CheckCircle2, ImageOff, SearchX } from "lucide-vue-next";
import EmptyState from "~/components/EmptyState.vue";
import { MENU_QUERY, type MenuCategory } from "~/composables/useMenu";
import { shrinkImage } from "~/composables/useImageResize";
import { useImageUrl } from "~/composables/useImageUrl";

type PhotoStatus = "PENDIENTE" | "APROBADA" | "RECHAZADA";
interface SentPhoto {
  id: string;
  url: string | null;
  menuItemName: string;
  status: PhotoStatus;
  rejectReason: string | null;
  createdAt: string;
}

const STATUS_LABELS: Record<PhotoStatus, string> = {
  PENDIENTE: "Pendiente de revisar",
  APROBADA: "Aprobada",
  RECHAZADA: "Rechazada",
};

const MY_PHOTOS = gql`
  query MyStaffProductPhotos {
    myStaffProductPhotos { id url menuItemName status rejectReason createdAt }
  }
`;
const WITHDRAW = gql`
  mutation WithdrawStaffProductPhoto($id: ID!) {
    withdrawStaffProductPhoto(id: $id)
  }
`;

const config = useRuntimeConfig();
const token = useCookie("lq_auth_token");
const { resolveImageUrl } = useImageUrl();
const { formatDateTime } = useStoreTime();

const { result: menuResult, loading: menuLoading, refetch: refetchMenu } = useQuery<{ menu: MenuCategory[] }>(MENU_QUERY);
const { result: photosResult, refetch: refetchPhotos } = useQuery<{ myStaffProductPhotos: SentPhoto[] }>(MY_PHOTOS, null, {
  fetchPolicy: "cache-and-network",
});

// Productos de la carta, sin las bolsas de cafe en grano: su foto es la del cafe (se cambia en «Café en grano»).
const products = computed(() =>
  (menuResult.value?.menu ?? []).flatMap((c) =>
    c.items
      .filter((i) => !i.coffee)
      .map((i) => ({ id: i.id, name: i.name, category: c.name, imageUrl: i.imageUrl, hasRealPhoto: i.hasRealPhoto }))
  )
);
const missingCount = computed(() => products.value.filter((p) => !p.hasRealPhoto).length);

const search = ref("");
const onlyMissing = ref(true);
const normalize = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const shownProducts = computed(() => {
  const q = normalize(search.value.trim());
  return products.value.filter(
    (p) => (!onlyMissing.value || !p.hasRealPhoto) && (!q || normalize(`${p.name} ${p.category}`).includes(q))
  );
});

// En el orden de la carta: una cabecera por categoria con los productos que quedan tras filtrar.
const shownGroups = computed(() => {
  const groups: { category: string; products: typeof shownProducts.value }[] = [];
  for (const p of shownProducts.value) {
    const last = groups[groups.length - 1];
    if (last?.category === p.category) last.products.push(p);
    else groups.push({ category: p.category, products: [p] });
  }
  return groups;
});

const sent = computed(() => photosResult.value?.myStaffProductPhotos ?? []);
// Por nombre (la foto guarda el nombre del producto al enviarla): basta para avisar de que ya hay una.
const pendingByItem = computed(() => {
  const counts = new Map<string, number>();
  for (const p of sent.value) if (p.status === "PENDIENTE") counts.set(p.menuItemName, (counts.get(p.menuItemName) ?? 0) + 1);
  return counts;
});

const uploadingId = ref("");
const withdrawingId = ref("");
const notice = ref("");
const noticeIsError = ref(false);

function say(message: string, isError = false) {
  notice.value = message;
  noticeIsError.value = isError;
}

async function upload(product: { id: string; name: string }, event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || uploadingId.value) return;
  uploadingId.value = product.id;
  say("");
  try {
    let photo: Blob;
    try {
      photo = await shrinkImage(file);
    } catch {
      throw new Error("No se pudo leer la foto: prueba con otra");
    }
    const body = new FormData();
    body.append("menuItemId", product.id);
    body.append("file", photo, "foto.jpg");
    const uploadsBase = String(config.public.graphqlHttp).replace(/\/graphql\/?$/, "");
    const res = await fetch(`${uploadsBase}/uploads/staff-photo`, {
      method: "POST",
      headers: token.value ? { Authorization: `Bearer ${token.value}` } : {},
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "No se pudo subir la foto");
    say(`Foto de ${product.name} enviada: gestión la revisará antes de ponerla en la carta.`);
    await refetchPhotos();
  } catch (err: any) {
    say(err?.message ?? "No se pudo subir la foto", true);
  } finally {
    uploadingId.value = "";
  }
}

async function withdraw(photo: SentPhoto) {
  withdrawingId.value = photo.id;
  say("");
  try {
    const { mutate } = useMutation(WITHDRAW);
    await mutate({ id: photo.id });
    say(`Foto de ${photo.menuItemName} retirada.`);
    await refetchPhotos();
  } catch (err: any) {
    say(err?.message ?? "No se pudo retirar la foto", true);
  } finally {
    withdrawingId.value = "";
  }
}

// Al volver a la seccion, la carta al dia: gestion puede haber puesto ya alguna foto como principal.
onMounted(() => refetchMenu());
</script>

<style scoped>
.staff-photos { display: flex; flex-direction: column; gap: 14px; }
.intro, .notice { margin: 0; }
.notice { color: var(--accent); }
.notice.error { color: var(--danger); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
.search { flex: 1 1 220px; min-width: 0; }
.toggle-row { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
.small { font-size: 13px; }

.category-group { display: flex; flex-direction: column; gap: 8px; }
.category-title { margin: 8px 0 0; text-transform: uppercase; display: flex; align-items: baseline; gap: 8px; }
.category-count { font-size: 13px; font-weight: 400; }
.product-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.product-row { display: flex; align-items: center; gap: 12px; padding: 10px 12px; }
.thumb { width: 56px; height: 56px; flex-shrink: 0; border-radius: 8px; object-fit: cover; background: var(--surface-alt); }
.thumb--empty { display: flex; align-items: center; justify-content: center; color: var(--text-muted); }
.product-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; overflow-wrap: anywhere; }
.badges { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; }
.badge { padding: 1px 8px; border-radius: 999px; background: var(--surface-alt); color: var(--text-muted); font-size: 12px; font-weight: 600; }
.badge--ok { background: var(--accent-soft); color: var(--on-accent-soft); }
.badge--pending { color: var(--accent); }

.upload { position: relative; display: inline-flex; align-items: center; gap: 6px; flex-shrink: 0; cursor: pointer; }
.upload input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.upload:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.upload.busy { opacity: 0.6; pointer-events: none; }

.sent-title { margin: 18px 0 0; text-transform: uppercase; }
.sent-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 12px; }
.sent-card { display: flex; flex-direction: column; gap: 8px; }
.sent-card img { display: block; width: 100%; aspect-ratio: 1 / 1; object-fit: cover; border-radius: 8px; background: var(--surface-alt); }
.sent-removed { display: flex; align-items: center; justify-content: center; aspect-ratio: 1 / 1; border-radius: 8px; background: var(--surface-alt); }
.sent-info { display: flex; flex-direction: column; gap: 2px; font-size: 14px; overflow-wrap: anywhere; }
.status { font-size: 13px; font-weight: 600; color: var(--text-muted); }
.status--APROBADA { color: var(--accent); }
.status--RECHAZADA { color: var(--danger); }
</style>
