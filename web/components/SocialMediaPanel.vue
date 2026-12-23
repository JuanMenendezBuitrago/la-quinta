<template>
  <!-- Redes sociales: para quien tiene el permiso «Redes sociales» (gestion siempre). Publica en el
       Instagram del local fotos y videos del personal ya aprobados (los de clientes no: solo
       autorizaron la carta). Gestion conecta la cuenta una vez con su Facebook (app de Meta, ver
       modules/instagram en la API); Facebook vuelve a /staff/instagram/callback, que deja el codigo
       en sessionStorage y trae aqui, donde se termina la conexion. -->
  <section class="social-panel">
    <!-- Conexion de la cuenta: solo gestion -->
    <div v-if="isGestion" class="card ig-account">
      <Instagram :size="22" aria-hidden="true" />
      <div class="ig-account-text">
        <template v-if="!status">
          <span class="muted">{{ statusLoading ? "Cargando…" : "No se pudo cargar el estado de Instagram" }}</span>
        </template>
        <template v-else-if="!status.configured">
          <strong>Instagram sin configurar</strong>
          <span class="muted">Falta poner la clave de la app de Meta en el servidor.</span>
        </template>
        <template v-else-if="!status.connected">
          <strong>Instagram sin conectar</strong>
          <span class="muted">Conecta la cuenta del local con tu Facebook.</span>
        </template>
        <template v-else>
          <strong>@{{ status.username }}</strong>
          <span v-if="status.needsReconnect" class="muted warn">
            <TriangleAlert :size="14" aria-hidden="true" /> Instagram ya no acepta el acceso: vuelve a conectar la cuenta.
          </span>
          <span v-else-if="status.expiresAt" class="muted" :class="{ warn: expiresSoon }">Acceso hasta el {{ formatDate(status.expiresAt) }}</span>
        </template>
      </div>
      <div v-if="status?.configured" class="ig-account-actions">
        <button class="button" :class="{ secondary: status.connected && !status.needsReconnect }" type="button" :disabled="busy" @click="connect">
          <RefreshCw v-if="status.connected" :size="16" aria-hidden="true" />
          {{ status.connected ? "Reconectar" : "Conectar Instagram" }}
        </button>
        <button
          v-if="status.connected"
          class="button secondary delete"
          type="button"
          :disabled="busy"
          :title="confirmingDisconnect ? 'Sí, desconectar' : 'Desconectar'"
          :aria-label="confirmingDisconnect ? 'Sí, desconectar' : 'Desconectar'"
          @click="disconnect"
        >
          <Unplug :size="16" aria-hidden="true" />
          <template v-if="confirmingDisconnect">¿Desconectar?</template>
        </button>
      </div>
    </div>

    <!-- El resto no ve la tarjeta: solo un aviso cuando no se puede publicar -->
    <p v-else-if="!canPublish" class="muted">{{ cannotPublishText }}</p>

    <!-- Ubicacion del local (gestion): en Instagram es una pagina de Facebook con direccion -->
    <div v-if="isGestion && status?.connected" class="card ig-location">
      <MapPin :size="18" aria-hidden="true" />
      <template v-if="!editingLocation">
        <span class="ig-location-text">
          <strong>{{ status.locationName ?? "Sin ubicación" }}</strong>
          <span v-if="!status.locationName" class="muted">Para añadirla a las publicaciones, pega la página de Facebook del local.</span>
        </span>
        <button class="button secondary" type="button" :disabled="busy" @click="startLocation">{{ status.locationName ? "Cambiar" : "Añadir" }}</button>
      </template>
      <form v-else class="ig-location-form" @submit.prevent="saveLocation">
        <input v-model="locationInput" type="text" placeholder="Enlace de la página de Facebook" aria-label="Página de Facebook del local" />
        <button class="button" type="submit" :disabled="busy">Guardar</button>
        <button v-if="status.locationName" class="button secondary delete" type="button" :disabled="busy" @click="clearLocation">Quitar</button>
        <button class="button secondary" type="button" :disabled="busy" @click="editingLocation = false">Cancelar</button>
      </form>
    </div>

    <p v-if="message" class="muted" :class="{ error: messageIsError }" role="status">{{ message }}</p>

    <form v-if="canPublish" class="card composer" @submit.prevent="publish">
      <div class="composer-head">
        <div class="kind-switch" role="radiogroup" aria-label="Tipo">
          <button type="button" role="radio" :aria-checked="kind === 'FEED'" :class="{ active: kind === 'FEED' }" @click="setKind('FEED')">Publicación</button>
          <button type="button" role="radio" :aria-checked="kind === 'STORY'" :class="{ active: kind === 'STORY' }" @click="setKind('STORY')">Historia</button>
        </div>
        <span class="muted">{{ kindLabel }}</span>
      </div>
      <p v-if="!mediaLoading && media.length === 0" class="muted">
        Aún no hay fotos ni vídeos del personal aprobados. Se suben desde «Fotos de productos» o desde la cola.
      </p>
      <div v-else class="media-grid" role="group" aria-label="Fotos y vídeos para publicar">
        <button
          v-for="m in media"
          :key="m.id"
          type="button"
          class="media-tile"
          :class="{ selected: selected.includes(m.id) }"
          :aria-pressed="selected.includes(m.id)"
          :title="m.menuItemName"
          :disabled="kind === 'FEED' && !selected.includes(m.id) && selected.length >= CAROUSEL_MAX"
          @click="toggle(m.id)"
        >
          <img :src="resolveImageUrl(m.mediaType === 'VIDEO' ? m.posterUrl : m.url) ?? ''" :alt="m.menuItemName" loading="lazy" />
          <span v-if="m.mediaType === 'VIDEO'" class="tile-video"><Play :size="14" aria-hidden="true" /></span>
          <span v-if="selected.includes(m.id)" class="tile-order">{{ kind === "STORY" ? "✓" : selected.indexOf(m.id) + 1 }}</span>
        </button>
      </div>

      <!-- Portada del Reel: un fotograma del video, elegido con el deslizador -->
      <div v-if="reelVideo" class="cover-picker">
        <video
          ref="coverVideo"
          :src="resolveImageUrl(reelVideo.url) ?? ''"
          :poster="resolveImageUrl(reelVideo.posterUrl) ?? undefined"
          muted
          playsinline
          preload="metadata"
          @loadedmetadata="onCoverMetadata"
        />
        <label class="cover-range">
          <span class="muted">Portada del Reel: segundo {{ (coverMs / 1000).toFixed(1) }}</span>
          <input v-model.number="coverMs" type="range" min="0" :max="coverMaxMs" step="100" :disabled="!coverMaxMs" @input="seekCover" />
        </label>
      </div>

      <template v-if="kind === 'FEED'">
        <label class="caption-field">
          <textarea v-model="caption" aria-label="Texto de la publicación" rows="4" :maxlength="CAPTION_MAX" placeholder="Texto de la publicación" />
          <span class="muted caption-count" :class="{ error: hashtagCount > HASHTAGS_MAX }">
            {{ caption.length }}/{{ CAPTION_MAX }} · {{ hashtagCount }}/{{ HASHTAGS_MAX }} hashtags
          </span>
        </label>
        <label class="caption-field">
          <span class="field-label"><MessageCircle :size="14" aria-hidden="true" /> Primer comentario (opcional)</span>
          <textarea
            v-model="firstComment"
            aria-label="Primer comentario"
            rows="2"
            :maxlength="CAPTION_MAX"
            :disabled="!status?.canComment"
            :placeholder="status?.canComment ? 'P. ej. los hashtags, para que el texto quede limpio' : 'Falta el permiso: gestión tiene que pulsar «Reconectar»'"
          />
          <span v-if="firstComment" class="muted caption-count" :class="{ error: commentHashtagCount > HASHTAGS_MAX }">
            {{ firstComment.length }}/{{ CAPTION_MAX }} · {{ commentHashtagCount }}/{{ HASHTAGS_MAX }} hashtags
          </span>
        </label>
        <label v-if="status?.locationName" class="switch">
          <input v-model="withLocation" type="checkbox" role="switch" />
          <span>Añadir ubicación: {{ status.locationName }}</span>
        </label>
      </template>
      <p v-else class="muted">Las historias van sin texto: solo la foto o el vídeo. Duran 24 horas.</p>

      <div class="composer-actions">
        <button v-if="selected.length" class="button secondary" type="button" :disabled="busy" @click="selected = []">Quitar selección</button>
        <button class="button" type="submit" :disabled="!canSubmit">
          <LoaderCircle v-if="busy" :size="16" class="spin" aria-hidden="true" />
          {{ kind === "STORY" ? "Publicar historia" : "Publicar en Instagram" }}
        </button>
      </div>
    </form>

    <div v-if="posts.length" class="card posts">
      <strong>Últimas publicaciones</strong>
      <ul>
        <li v-for="p in posts" :key="p.id" class="post">
          <img v-if="p.thumbnails[0]" :src="resolveImageUrl(p.thumbnails[0]) ?? ''" alt="" class="post-thumb" />
          <div class="post-text">
            <span class="post-status" :class="p.status.toLowerCase()">
              <LoaderCircle v-if="p.status === 'PUBLICANDO'" :size="14" class="spin" aria-hidden="true" />
              <CircleCheck v-else-if="p.status === 'PUBLICADA'" :size="14" aria-hidden="true" />
              <TriangleAlert v-else :size="14" aria-hidden="true" />
              {{ p.kind === "STORY" ? "Historia · " : "" }}{{ POST_STATUS[p.status] }}
              <span class="muted">· {{ formatDateTime(p.createdAt) }}{{ p.staffName ? ` · ${p.staffName}` : "" }}</span>
            </span>
            <span v-if="p.caption" class="muted post-caption">{{ p.caption }}</span>
            <span v-if="p.error" class="muted error">{{ p.error }}</span>
            <span v-if="p.commentError" class="muted warn">{{ p.commentError }}</span>
          </div>
          <a v-if="p.permalink" :href="p.permalink" target="_blank" rel="noopener noreferrer" class="post-link" title="Ver en Instagram" aria-label="Ver en Instagram">
            <ExternalLink :size="16" aria-hidden="true" />
          </a>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { CircleCheck, ExternalLink, Instagram, LoaderCircle, MapPin, MessageCircle, Play, RefreshCw, TriangleAlert, Unplug } from "lucide-vue-next";
import { useImageUrl } from "~/composables/useImageUrl";

const CAPTION_MAX = 2200;
const HASHTAGS_MAX = 30;
const CAROUSEL_MAX = 10;
/** Lo deja /staff/instagram/callback al volver de Facebook. */
const PENDING_KEY = "lq-instagram-callback";

type PostStatus = "PUBLICANDO" | "PUBLICADA" | "ERROR";
const POST_STATUS: Record<PostStatus, string> = { PUBLICANDO: "Publicando…", PUBLICADA: "Publicada", ERROR: "No se publicó" };

interface IgStatus {
  configured: boolean;
  connected: boolean;
  username: string | null;
  expiresAt: string | null;
  needsReconnect: boolean;
  canComment: boolean;
  locationName: string | null;
  locationId: string | null;
}
interface MediaOption {
  id: string;
  mediaType: "FOTO" | "VIDEO";
  url: string;
  posterUrl: string | null;
  menuItemName: string;
}
type Kind = "FEED" | "STORY";
interface Post {
  id: string;
  kind: Kind;
  caption: string;
  commentError: string | null;
  status: PostStatus;
  error: string | null;
  permalink: string | null;
  thumbnails: string[];
  staffName: string | null;
  createdAt: string;
}

const STATUS_FIELDS = "configured connected username expiresAt needsReconnect canComment locationName locationId";
const POST_FIELDS = "id kind caption commentError status error permalink thumbnails staffName createdAt";
const STATUS_QUERY = gql`query InstagramStatus { instagramStatus { ${STATUS_FIELDS} } }`;
const MEDIA_QUERY = gql`
  query InstagramMediaOptions {
    instagramMediaOptions { id mediaType url posterUrl menuItemName }
  }
`;
const POSTS_QUERY = gql`query InstagramPosts { instagramPosts { ${POST_FIELDS} } }`;
const CONNECT_URL = gql`mutation InstagramConnectUrl { instagramConnectUrl }`;
const CONNECT = gql`mutation ConnectInstagram($code: String!, $state: String!) { connectInstagram(code: $code, state: $state) { ${STATUS_FIELDS} } }`;
const DISCONNECT = gql`mutation DisconnectInstagram { disconnectInstagram { ${STATUS_FIELDS} } }`;
const SET_LOCATION = gql`mutation SetInstagramLocation($page: String) { setInstagramLocation(page: $page) { ${STATUS_FIELDS} } }`;
const PUBLISH = gql`mutation PublishToInstagram($input: InstagramPublishInput!) { publishToInstagram(input: $input) { ${POST_FIELDS} } }`;

const { staff } = useStaffAuth();
const { resolveImageUrl } = useImageUrl();
const { formatDateTime, timeZone } = useStoreTime();
const isGestion = computed(() => staff.value?.role === "gestion");

const { result: statusResult, loading: statusLoading, refetch: refetchStatus } = useQuery<{ instagramStatus: IgStatus }>(STATUS_QUERY, null, {
  fetchPolicy: "cache-and-network",
});
const status = computed(() => statusResult.value?.instagramStatus ?? null);
const canPublish = computed(() => !!status.value?.configured && status.value.connected && !status.value.needsReconnect);

/** Para quien no es gestion: por que no sale el formulario de publicar. */
const cannotPublishText = computed(() => {
  if (!status.value) return statusLoading.value ? "Cargando…" : "No se pudo cargar el estado de Instagram";
  return "Ahora no se puede publicar: gestión tiene que conectar la cuenta de Instagram.";
});

const { result: mediaResult, loading: mediaLoading } = useQuery<{ instagramMediaOptions: MediaOption[] }>(MEDIA_QUERY, null, () => ({
  enabled: canPublish.value,
  fetchPolicy: "cache-and-network",
}));
const media = computed(() => mediaResult.value?.instagramMediaOptions ?? []);

const { result: postsResult, refetch: refetchPosts } = useQuery<{ instagramPosts: Post[] }>(POSTS_QUERY, null, {
  fetchPolicy: "cache-and-network",
});
const posts = computed(() => postsResult.value?.instagramPosts ?? []);

const { mutate: getConnectUrl } = useMutation<{ instagramConnectUrl: string }>(CONNECT_URL);
const { mutate: connectMutation } = useMutation(CONNECT);
const { mutate: disconnectMutation } = useMutation(DISCONNECT);
const { mutate: publishMutation } = useMutation<{ publishToInstagram: Post }>(PUBLISH);
const { mutate: setLocationMutation } = useMutation(SET_LOCATION);

const kind = ref<Kind>("FEED");
const selected = ref<string[]>([]);
const caption = ref("");
const firstComment = ref("");
/** Con ubicacion del local guardada, por defecto se añade. */
const withLocation = ref(true);
const busy = ref(false);
const message = ref("");
const messageIsError = ref(false);

function say(text: string, isError = false) {
  message.value = text;
  messageIsError.value = isError;
}

const countHashtags = (text: string) => (text.match(/#[^\s#]+/g) ?? []).length;
const hashtagCount = computed(() => countHashtags(caption.value));
const commentHashtagCount = computed(() => countHashtags(firstComment.value));
const kindLabel = computed(() => {
  const picked = media.value.filter((m) => selected.value.includes(m.id));
  if (kind.value === "STORY") return picked.length ? (picked[0].mediaType === "VIDEO" ? "Historia con vídeo" : "Historia con foto") : "Elige una foto o un vídeo";
  if (picked.length === 0) return "Elige hasta 10 fotos o vídeos";
  if (picked.length > 1) return `Carrusel de ${picked.length}`;
  return picked[0].mediaType === "VIDEO" ? "Reel" : "Foto";
});
const canSubmit = computed(
  () =>
    !busy.value &&
    selected.value.length > 0 &&
    (kind.value === "STORY" || (hashtagCount.value <= HASHTAGS_MAX && commentHashtagCount.value <= HASHTAGS_MAX))
);

/** Reel: un video solo en una publicacion. Su portada se elige con un deslizador. */
const reelVideo = computed(() => {
  if (kind.value !== "FEED" || selected.value.length !== 1) return null;
  const m = media.value.find((x) => x.id === selected.value[0]);
  return m?.mediaType === "VIDEO" ? m : null;
});
const coverVideo = ref<HTMLVideoElement | null>(null);
const coverMs = ref(0);
const coverMaxMs = ref(0);
/** Si se ha movido el deslizador (si no, Instagram elige la portada). */
const coverTouched = ref(false);
watch(reelVideo, () => {
  coverMs.value = 0;
  coverMaxMs.value = 0;
  coverTouched.value = false;
});
function onCoverMetadata() {
  const d = coverVideo.value?.duration;
  coverMaxMs.value = d && Number.isFinite(d) ? Math.floor(d * 1000) : 0;
}
function seekCover() {
  coverTouched.value = true;
  if (coverVideo.value) coverVideo.value.currentTime = coverMs.value / 1000;
}

function setKind(next: Kind) {
  kind.value = next;
  // Una historia lleva una sola cosa: se queda la primera elegida.
  if (next === "STORY" && selected.value.length > 1) selected.value = selected.value.slice(0, 1);
}

const editingLocation = ref(false);
const locationInput = ref("");
function startLocation() {
  locationInput.value = "";
  editingLocation.value = true;
}
async function saveLocation() {
  if (!locationInput.value.trim()) return;
  busy.value = true;
  say("");
  try {
    await setLocationMutation({ page: locationInput.value });
    await refetchStatus();
    editingLocation.value = false;
    say(`Ubicación guardada: ${status.value?.locationName ?? ""}`);
  } catch (err: any) {
    say(err?.message ?? "No se pudo guardar la ubicación", true);
  } finally {
    busy.value = false;
  }
}
async function clearLocation() {
  busy.value = true;
  say("");
  try {
    await setLocationMutation({ page: null });
    await refetchStatus();
    editingLocation.value = false;
    say("Ubicación quitada.");
  } catch (err: any) {
    say(err?.message ?? "No se pudo quitar la ubicación", true);
  } finally {
    busy.value = false;
  }
}
const expiresSoon = computed(() => {
  const at = status.value?.expiresAt;
  return !!at && new Date(at).getTime() - Date.now() < 10 * 24 * 3600_000;
});

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("es-ES", { timeZone, day: "numeric", month: "long" });
}

function toggle(id: string) {
  const i = selected.value.indexOf(id);
  if (i >= 0) selected.value.splice(i, 1);
  else if (kind.value === "STORY") selected.value = [id];
  else if (selected.value.length < CAROUSEL_MAX) selected.value.push(id);
}

async function connect() {
  busy.value = true;
  say("");
  try {
    const result = await getConnectUrl();
    const url = result?.data?.instagramConnectUrl;
    if (!url) throw new Error("No se pudo empezar la conexión");
    window.location.href = url;
  } catch (err: any) {
    say(err?.message ?? "No se pudo empezar la conexión", true);
    busy.value = false;
  }
}

/** Dos pasos: el primer toque pide confirmacion (se olvida a los 5 s). */
const confirmingDisconnect = ref(false);
let confirmTimer: ReturnType<typeof setTimeout> | null = null;

async function disconnect() {
  if (!confirmingDisconnect.value) {
    confirmingDisconnect.value = true;
    confirmTimer = setTimeout(() => (confirmingDisconnect.value = false), 5000);
    return;
  }
  if (confirmTimer) clearTimeout(confirmTimer);
  confirmingDisconnect.value = false;
  busy.value = true;
  say("");
  try {
    await disconnectMutation();
    await refetchStatus();
    say("Cuenta de Instagram desconectada.");
  } catch (err: any) {
    say(err?.message ?? "No se pudo desconectar", true);
  } finally {
    busy.value = false;
  }
}

/** Vuelta de Facebook: termina la conexion con el codigo que dejo la pagina del callback. */
async function finishConnect() {
  const raw = sessionStorage.getItem(PENDING_KEY);
  if (!raw) return;
  sessionStorage.removeItem(PENDING_KEY);
  let pending: { code?: string; state?: string; error?: string };
  try {
    pending = JSON.parse(raw);
  } catch {
    return;
  }
  if (pending.error || !pending.code || !pending.state) {
    say(pending.error || "No se completó la conexión con Instagram", true);
    return;
  }
  busy.value = true;
  try {
    await connectMutation({ code: pending.code, state: pending.state });
    await refetchStatus();
    say(`Instagram conectado: ya se puede publicar.`);
  } catch (err: any) {
    say(err?.message ?? "No se pudo conectar Instagram", true);
  } finally {
    busy.value = false;
  }
}

async function publish() {
  if (!canSubmit.value) return;
  busy.value = true;
  say("");
  try {
    const story = kind.value === "STORY";
    await publishMutation({
      input: {
        photoIds: selected.value,
        kind: kind.value,
        caption: story ? null : caption.value,
        firstComment: story || !status.value?.canComment ? null : firstComment.value,
        withLocation: !story && !!status.value?.locationId && withLocation.value,
        coverOffsetMs: reelVideo.value && coverTouched.value ? coverMs.value : null,
      },
    });
    selected.value = [];
    caption.value = "";
    firstComment.value = "";
    say("Publicando en Instagram… Puedes seguir con otra cosa: aquí abajo verás cuándo sale.");
    await refetchPosts();
  } catch (err: any) {
    say(err?.message ?? "No se pudo publicar", true);
  } finally {
    busy.value = false;
  }
}

// Mientras alguna se esta publicando, se mira cada 5 s como va.
let pollTimer: ReturnType<typeof setInterval> | null = null;
watch(
  () => posts.value.some((p) => p.status === "PUBLICANDO"),
  (publishing) => {
    if (publishing && !pollTimer) pollTimer = setInterval(() => refetchPosts(), 5000);
    if (!publishing && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  },
  { immediate: true }
);
onBeforeUnmount(() => {
  if (pollTimer) clearInterval(pollTimer);
});

onMounted(() => finishConnect());
</script>

<style scoped>
.social-panel { display: flex; flex-direction: column; gap: 14px; }
.ig-account { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ig-account-text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 180px; }
.ig-account-actions { display: flex; gap: 8px; }
.ig-account-actions .button { display: inline-flex; align-items: center; gap: 6px; }
.warn { color: var(--color5); display: inline-flex; align-items: center; gap: 4px; }
.error { color: var(--danger); }

.ig-location { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ig-location-text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 160px; }
.ig-location-form { display: flex; gap: 8px; flex: 1; flex-wrap: wrap; }
.ig-location-form input { flex: 1; min-width: 200px; }

.composer { display: flex; flex-direction: column; gap: 12px; }
.kind-switch { display: inline-flex; border: 1px solid var(--border-strong); border-radius: 999px; overflow: hidden; }
.kind-switch button {
  padding: 6px 14px; border: 0; background: transparent; color: var(--text-muted); font: inherit; font-size: 14px; cursor: pointer;
}
.kind-switch button.active { background: var(--accent); color: var(--bg); font-weight: 600; }
.field-label { display: inline-flex; align-items: center; gap: 4px; font-size: 14px; color: var(--text-muted); }
.cover-picker { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; }
.cover-picker video { width: 96px; aspect-ratio: 9 / 16; object-fit: cover; border-radius: 8px; background: #000; }
.cover-range { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 180px; }
.cover-range input { width: 100%; }
.composer-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }
.media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; max-height: 300px; overflow-y: auto; }
.media-tile {
  position: relative; aspect-ratio: 1; padding: 0; border: 2px solid transparent; border-radius: 8px;
  overflow: hidden; background: var(--surface-alt); cursor: pointer;
}
.media-tile img { width: 100%; height: 100%; object-fit: cover; display: block; }
.media-tile.selected { border-color: var(--accent); }
.media-tile:disabled { opacity: 0.4; cursor: not-allowed; }
.tile-video {
  position: absolute; left: 4px; bottom: 4px; display: grid; place-items: center; width: 22px; height: 22px;
  border-radius: 50%; background: rgba(0, 0, 0, 0.6); color: #fff;
}
.tile-order {
  position: absolute; right: 4px; top: 4px; min-width: 22px; height: 22px; padding: 0 6px; display: grid; place-items: center;
  border-radius: 11px; background: var(--accent); color: var(--bg); font-size: 13px; font-weight: 600;
}
.caption-field { display: flex; flex-direction: column; gap: 4px; }
.caption-field textarea { width: 100%; resize: vertical; font: inherit; }
.caption-count { align-self: flex-end; font-size: 12px; }
.composer-actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.composer-actions .button { display: inline-flex; align-items: center; gap: 6px; }

.posts { display: flex; flex-direction: column; gap: 10px; }
.posts ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
.post { display: flex; gap: 10px; align-items: flex-start; }
.post-thumb { width: 48px; height: 48px; object-fit: cover; border-radius: 6px; flex-shrink: 0; }
.post-text { display: flex; flex-direction: column; gap: 2px; flex: 1; min-width: 0; }
.post-status { display: inline-flex; align-items: center; gap: 4px; flex-wrap: wrap; font-weight: 600; }
.post-status.error { color: var(--danger); }
.post-caption { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: pre-line; }
.post-link { color: var(--accent); padding: 4px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
</style>
