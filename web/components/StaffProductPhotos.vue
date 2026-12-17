<template>
  <!-- Apartado de cada persona del personal: fotos reales de los productos para ir sustituyendo las
       generadas con IA. Se reducen en el movil (y pierden el EXIF) antes de subirlas; entran
       pendientes y gestion decide en «Fotos de productos» si las publica o las usa como principal. -->
  <section class="staff-photos">
    <p class="muted intro">
      Las fotos de la carta están hechas con IA y queremos ir cambiándolas por fotos reales. Haz una foto o un vídeo corto
      del producto (bien iluminado, sin personas; vídeos de hasta {{ MAX_VIDEO_SECONDS }} segundos) y súbelo aquí: gestión lo revisa
      antes de ponerlo en la carta.
    </p>

    <h2 class="sent-title">Fotos y vídeos que has enviado</h2>
    <!-- Sin fotos aun: un muro de mentira (skeleton) con el aviso encima. Mientras carga, el muro sin
         el aviso, para no decir «aun no has enviado ninguna» a quien si las tiene. -->
    <div v-if="!sent.length" class="sent-empty" :class="{ loading: photosLoading }" :aria-busy="photosLoading">
      <div class="skeleton-wall" aria-hidden="true">
        <span v-for="(h, i) in SKELETON_HEIGHTS" :key="i" class="skeleton-card">
          <span class="skeleton-photo" :style="{ height: `${h}px` }" />
          <span class="skeleton-line" />
          <span class="skeleton-line short" />
        </span>
      </div>
      <div v-if="!photosLoading" class="skeleton-message">
        <Camera :size="26" :stroke-width="1.6" aria-hidden="true" />
        <strong>Aquí aparecerán tus fotos y vídeos</strong>
        <span class="muted">Elige un producto de la carta, aquí debajo, y súbele una foto o un vídeo.</span>
      </div>
    </div>
    <!-- Muro tipo masonry (grid): por filas, la mas reciente arriba a la izquierda, cada foto con su
         proporcion real. Ver useMasonry. -->
    <div ref="sentGrid" class="sent-grid">
      <article v-for="photo in sent" :key="photo.id" class="card sent-card">
        <span v-if="photo.processing" class="sent-removed muted"><Loader2 :size="18" class="spin" aria-hidden="true" /> Procesando vídeo…</span>
        <video
          v-else-if="photo.url && photo.mediaType === 'VIDEO'"
          :src="resolveImageUrl(photo.url) ?? undefined"
          :poster="resolveImageUrl(photo.posterUrl) ?? undefined"
          controls
          playsinline
          preload="none"
          :aria-label="`Vídeo de ${photo.menuItemName}`"
        />
        <img v-else-if="photo.url" :src="resolveImageUrl(photo.url) ?? undefined" :alt="`Foto de ${photo.menuItemName}`" loading="lazy" />
        <span v-else class="sent-removed muted">{{ photo.mediaType === "VIDEO" ? "Vídeo no disponible" : "Foto borrada" }}</span>
        <div class="sent-info">
          <strong>{{ photo.menuItemName }}</strong>
          <span class="muted small">{{ formatDateTime(photo.createdAt) }}</span>
          <span class="status" :class="`status--${photo.status}`">
            {{ STATUS_LABELS[photo.status] }}{{ photo.rejectReason ? `: ${photo.rejectReason}` : "" }}
          </span>
        </div>
        <!-- Solo quien la envio puede borrarla. Las ya revisadas, con confirmacion en la tarjeta
             (sin confirm() del navegador). Si es la principal del producto, esa es una copia y se queda. -->
        <div v-if="confirmingId === photo.id" class="confirm-box">
          <span class="small">{{ confirmText(photo) }}</span>
          <div class="confirm-actions">
            <button class="button danger-solid" type="button" :disabled="withdrawingId === photo.id" @click="withdraw(photo)">
              {{ withdrawingId === photo.id ? "Borrando…" : "Borrar" }}
            </button>
            <button class="button secondary" type="button" :disabled="withdrawingId === photo.id" @click="confirmingId = ''">Volver</button>
          </div>
        </div>
        <button
          v-else
          class="button secondary cancel"
          type="button"
          :disabled="withdrawingId === photo.id"
          @click="photo.status === 'PENDIENTE' ? withdraw(photo) : (confirmingId = photo.id)"
        >
          {{ withdrawingId === photo.id ? "Retirando…" : photo.status === "PENDIENTE" ? "Retirar" : "Borrar" }}
        </button>
      </article>
    </div>

    <h2 class="list-title">Productos de la carta</h2>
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

    <!-- Una categoria por grupo, plegadas al entrar: se abren al tocarlas o al buscar -->
    <div v-if="shownGroups.length" class="category-groups">
      <CollapsibleGroup
        v-for="group in shownGroups"
        :key="group.category"
        :title="group.category"
        :open="openGroups.has(group.category)"
        @update:open="toggleGroup(group.category)"
      >
        <template #meta>{{ group.products.length }}</template>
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
                accept="image/*,video/*"
                :disabled="!!uploadingId"
                @change="upload(p, $event)"
              />
              <Camera :size="16" :stroke-width="1.8" aria-hidden="true" />
              {{ uploadingId === p.id ? (progress != null ? `Subiendo ${progress} %` : "Subiendo…") : "Foto o vídeo" }}
            </label>
          </li>
        </ul>
      </CollapsibleGroup>
    </div>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Camera, CheckCircle2, ImageOff, Loader2, SearchX } from "lucide-vue-next";
import CollapsibleGroup from "~/components/CollapsibleGroup.vue";
import EmptyState from "~/components/EmptyState.vue";
import { MENU_QUERY, type MenuCategory } from "~/composables/useMenu";
import { shrinkImage } from "~/composables/useImageResize";
import { useImageUrl } from "~/composables/useImageUrl";
import { useMasonry } from "~/composables/useMasonry";

type PhotoStatus = "PENDIENTE" | "APROBADA" | "RECHAZADA";
/** Los mismos limites que la API (photos/video.ts). */
const MAX_VIDEO_SECONDS = 60;
const MAX_VIDEO_MB = 200;

interface SentPhoto {
  id: string;
  url: string | null;
  mediaType: "FOTO" | "VIDEO";
  posterUrl: string | null;
  processing: boolean;
  menuItemName: string;
  status: PhotoStatus;
  rejectReason: string | null;
  usedAsMain: boolean;
  createdAt: string;
}

const STATUS_LABELS: Record<PhotoStatus, string> = {
  PENDIENTE: "Pendiente de revisar",
  APROBADA: "Aprobada",
  RECHAZADA: "Rechazada",
};

const MY_PHOTOS = gql`
  query MyStaffProductPhotos {
    myStaffProductPhotos { id url mediaType posterUrl processing menuItemName status rejectReason usedAsMain createdAt }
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
const { result: photosResult, loading: photosLoading, refetch: refetchPhotos } = useQuery<{ myStaffProductPhotos: SentPhoto[] }>(MY_PHOTOS, null, {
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

// Categorias desplegadas: ninguna al entrar. Al buscar se abren las que tienen resultados (si no, no se verian).
const openGroups = ref(new Set<string>());
function toggleGroup(category: string) {
  const next = new Set(openGroups.value);
  if (!next.delete(category)) next.add(category);
  openGroups.value = next;
}
watch(
  () => search.value.trim(),
  (q) => {
    if (q) openGroups.value = new Set([...openGroups.value, ...shownGroups.value.map((g) => g.category)]);
  }
);

const sent = computed(() => photosResult.value?.myStaffProductPhotos ?? []);
const sentGrid = ref<HTMLElement | null>(null);
/** Altos (px) de las fotos del muro de mentira: distintos, para que se lea como un mosaico. */
const SKELETON_HEIGHTS = [170, 120, 200, 140, 180, 110];
useMasonry(sentGrid);
// Por nombre (la foto guarda el nombre del producto al enviarla): basta para avisar de que ya hay una.
const pendingByItem = computed(() => {
  const counts = new Map<string, number>();
  for (const p of sent.value) if (p.status === "PENDIENTE") counts.set(p.menuItemName, (counts.get(p.menuItemName) ?? 0) + 1);
  return counts;
});

const uploadingId = ref("");
const withdrawingId = ref("");
const confirmingId = ref("");

// Mientras haya videos convirtiendose, se mira cada pocos segundos si ya estan.
let pollTimer: ReturnType<typeof setInterval> | null = null;
watch(
  () => sent.value.some((p) => p.processing),
  (processing) => {
    if (processing && !pollTimer) pollTimer = setInterval(() => refetchPhotos(), 5000);
    if (!processing && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer);
});

function confirmText(photo: SentPhoto) {
  if (photo.usedAsMain) return "Es la foto principal del producto y lo seguirá siendo (es una copia). ¿Borrar la tuya?";
  if (photo.mediaType === "VIDEO") return photo.status === "APROBADA" ? "Dejará de salir en la ficha del producto. ¿Borrar el vídeo?" : "¿Borrar el vídeo?";
  if (photo.status === "APROBADA") return "Dejará de salir en la ficha del producto. ¿Borrarla?";
  return "¿Borrarla?";
}
const notice = ref("");
const noticeIsError = ref(false);

function say(message: string, isError = false) {
  notice.value = message;
  noticeIsError.value = isError;
}

const progress = ref<number | null>(null);
const uploadsBase = () => String(config.public.graphqlHttp).replace(/\/graphql\/?$/, "");

/** Duracion de un video del dispositivo (null si el navegador no la sabe leer: lo comprueba la API). */
function videoDuration(file: File) {
  return new Promise<number | null>((resolve) => {
    const el = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    el.preload = "metadata";
    el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null);
    el.onerror = () => done(null);
    el.src = url;
  });
}

/** Sube el video con XMLHttpRequest para ir mostrando el porcentaje (fetch no lo da). */
function sendVideo(product: { id: string }, file: File) {
  return new Promise<void>((resolve, reject) => {
    const body = new FormData();
    body.append("menuItemId", product.id);
    body.append("file", file, file.name || "video.mp4");
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${uploadsBase()}/uploads/staff-video`);
    if (token.value) xhr.setRequestHeader("Authorization", `Bearer ${token.value}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) progress.value = Math.min(99, Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let data: any = {};
      try {
        data = JSON.parse(xhr.responseText);
      } catch {}
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error(data.error ?? (xhr.status === 413 ? `El vídeo es demasiado grande (máximo ${MAX_VIDEO_MB} MB)` : "No se pudo subir el vídeo")));
    };
    xhr.onerror = () => reject(new Error("Se cortó la conexión al subir el vídeo"));
    xhr.send(body);
  });
}

async function uploadVideo(product: { id: string; name: string }, file: File) {
  if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`El vídeo es demasiado grande (máximo ${MAX_VIDEO_MB} MB)`);
  const duration = await videoDuration(file);
  if (duration != null && duration > MAX_VIDEO_SECONDS + 1) throw new Error(`El vídeo dura demasiado (máximo ${MAX_VIDEO_SECONDS} segundos): recórtalo y vuelve a subirlo`);
  progress.value = 0;
  await sendVideo(product, file);
  say(`Vídeo de ${product.name} enviado: se está procesando y después gestión lo revisará.`);
  await refetchPhotos();
}

async function upload(product: { id: string; name: string }, event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || uploadingId.value) return;
  uploadingId.value = product.id;
  say("");
  try {
    if (file.type.startsWith("video/")) return await uploadVideo(product, file);
    let photo: Blob;
    try {
      photo = await shrinkImage(file);
    } catch {
      throw new Error("No se pudo leer la foto: prueba con otra");
    }
    const body = new FormData();
    body.append("menuItemId", product.id);
    body.append("file", photo, "foto.jpg");
    const res = await fetch(`${uploadsBase()}/uploads/staff-photo`, {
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
    progress.value = null;
  }
}

async function withdraw(photo: SentPhoto) {
  withdrawingId.value = photo.id;
  say("");
  try {
    const { mutate } = useMutation(WITHDRAW);
    await mutate({ id: photo.id });
    const what = photo.mediaType === "VIDEO" ? "Vídeo" : "Foto";
    const done = photo.status === "PENDIENTE" ? "retirad" : "borrad";
    say(`${what} de ${photo.menuItemName} ${done}${photo.mediaType === "VIDEO" ? "o" : "a"}.`);
    confirmingId.value = "";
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
/* Tan ancha como Pedidos y la cabecera (.wide-head), aunque sea de una sola columna (como CompetitorsAdmin.vue) */
@media (min-width: 1000px) and (orientation: landscape) {
  .staff-photos {
    --wide-width: min(1160px, calc(100vw - 40px));
    width: var(--wide-width);
    margin-left: calc((100% - var(--wide-width)) / 2);
  }
}
.intro, .notice { margin: 0; }
.notice { color: var(--accent); }
.notice.error { color: var(--danger); }
.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
.search { flex: 1 1 220px; min-width: 0; }
.toggle-row { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
.small { font-size: 13px; }

.category-groups { display: flex; flex-direction: column; }
/* Rejilla de tarjetas: una columna en movil, varias en pantallas anchas */
.product-list { list-style: none; margin: 0; padding: 10px 0 14px; display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 8px; }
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

.sent-title { margin: 0; text-transform: uppercase; }
.list-title { margin: 18px 0 0; text-transform: uppercase; }
/* Muro tipo masonry con grid: columnas de ~180px (dos en el movil) y cada foto con su proporcion
   real, sin recortar. Filas de 4px (MASONRY_ROW en useMasonry) y sin hueco entre filas: el hueco va
   dentro del span que calcula useMasonry. Donde el navegador ya hace masonry, lo hace el solo. */
.sent-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(180px, calc(50% - 6px)), 1fr));
  grid-auto-rows: 4px;
  column-gap: 12px;
  row-gap: 0;
  align-items: start;
}
@supports (grid-template-rows: masonry) {
  .sent-grid { grid-template-rows: masonry; grid-auto-rows: auto; row-gap: 12px; }
}
/* Poco relleno: en un muro manda la foto (con el de .card, en el movil quedaba pequeña) */
/* Muro de mentira sin fotos: columnas (el orden da igual), difuminado hacia abajo, con el aviso
   centrado encima. Brillo que pasa, salvo con movimiento reducido. */
.sent-empty { position: relative; max-height: 300px; overflow: hidden; }
.skeleton-wall {
  columns: 180px;
  column-gap: 12px;
  -webkit-mask-image: linear-gradient(to bottom, #000 30%, transparent);
  mask-image: linear-gradient(to bottom, #000 30%, transparent);
}
.sent-empty:not(.loading) .skeleton-wall { opacity: 0.55; }
@media (max-width: 640px) { .skeleton-wall { columns: 2; } }
.skeleton-card { display: flex; flex-direction: column; gap: 8px; break-inside: avoid; margin-bottom: 12px; padding: 8px 8px 12px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.skeleton-photo, .skeleton-line { display: block; border-radius: 8px; background: linear-gradient(100deg, var(--surface-alt) 40%, var(--border-strong) 50%, var(--surface-alt) 60%) 0 0 / 300% 100%; animation: skeleton-shine 1.6s linear infinite; }
.skeleton-line { height: 10px; margin: 0 4px; border-radius: 5px; }
.skeleton-line.short { width: 55%; }
@keyframes skeleton-shine { from { background-position: 100% 0; } to { background-position: 0 0; } }
@media (prefers-reduced-motion: reduce) { .skeleton-photo, .skeleton-line { animation: none; } }
.skeleton-message {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 16px;
  text-align: center;
  color: var(--accent);
}
.skeleton-message strong { color: var(--text); font-size: 17px; }
.skeleton-message .muted { max-width: 32ch; font-size: 14px; }
.sent-card { display: flex; flex-direction: column; gap: 8px; min-width: 0; padding: 8px 8px 10px; }
.sent-info, .confirm-box { padding: 0 4px; }
.sent-card video { display: block; width: 100%; height: auto; border-radius: 8px; background: #000; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.sent-card img { display: block; width: 100%; height: auto; min-height: 80px; border-radius: 8px; background: var(--surface-alt); }
.sent-removed { display: flex; align-items: center; justify-content: center; gap: 6px; text-align: center; padding: 8px; aspect-ratio: 1 / 1; border-radius: 8px; background: var(--surface-alt); }
.sent-info { display: flex; flex-direction: column; gap: 2px; font-size: 14px; overflow-wrap: anywhere; }
.status { font-size: 13px; font-weight: 600; color: var(--text-muted); }
.status--APROBADA { color: var(--accent); }
.status--RECHAZADA { color: var(--danger); }
.confirm-box { display: flex; flex-direction: column; gap: 6px; }
.confirm-actions { display: flex; gap: 6px; flex-wrap: wrap; }
.danger-solid { background: var(--danger); border-color: var(--danger); color: var(--on-danger); }
</style>
