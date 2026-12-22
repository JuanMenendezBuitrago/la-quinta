<template>
  <!-- QR para enseñar al cliente en la tablet o el movil y que lo escanee con su camara: la web (la
       carta), Instagram, las reseñas de Google y el wifi, en un carrusel que se pasa deslizando (o con
       las flechas y los puntos). Todos menos la web, solo si estan en Configuración. Se abre con open(); se cierra con
       la ×, pulsando fuera o con Escape. Fondo negro y el QR en el crema del texto de la web. -->
  <dialog ref="dialog" class="qr-dialog" aria-label="Códigos QR" autofocus @click.self="close">
    <div class="qr-dialog-body">
      <button type="button" class="close" aria-label="Cerrar" @click="close">×</button>

      <div ref="track" class="qr-track" @scroll.passive="onScroll">
        <section
          v-for="(slide, i) in slides"
          :key="slide.id"
          class="qr-slide"
          :aria-label="`${slide.title} (${i + 1} de ${slides.length})`"
          :aria-hidden="i !== current"
        >
          <h2 class="qr-title">{{ slide.title }}</h2>
          <p class="qr-hint">{{ slide.hint }}</p>
          <div class="qr" role="img" :aria-label="`Código QR: ${slide.title}`" v-html="slide.svg" />
          <p class="qr-caption">{{ slide.caption }}</p>
          <p v-if="slide.detail" class="qr-detail">{{ slide.detail }}</p>
        </section>
      </div>

      <div v-if="slides.length > 1" class="qr-nav">
        <button type="button" class="qr-arrow" aria-label="Anterior" :disabled="current === 0" @click="goTo(current - 1)">
          <ChevronLeft :size="22" :stroke-width="1.8" />
        </button>
        <div class="qr-dots" role="tablist" aria-label="Elegir código QR">
          <button
            v-for="(slide, i) in slides"
            :key="slide.id"
            type="button"
            role="tab"
            class="qr-dot"
            :class="{ active: i === current }"
            :aria-selected="i === current"
            :aria-label="slide.title"
            @click="goTo(i)"
          />
        </div>
        <button type="button" class="qr-arrow" aria-label="Siguiente" :disabled="current === slides.length - 1" @click="goTo(current + 1)">
          <ChevronRight :size="22" :stroke-width="1.8" />
        </button>
      </div>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { ChevronLeft, ChevronRight } from "lucide-vue-next";
import { SITE_SETTINGS_QUERY, WIFI_SETTINGS_QUERY, useGoogleReviewUrl, type SiteSettings, type WifiSettings } from "~/composables/useSiteSettings";
import { GOOGLE_LOGO, INSTAGRAM_LOGO, WIFI_LOGO, cherubLogo, qrSvg, wifiQrText, type QrLogo } from "~/utils/qrSvg";

// Colores: fondo negro y el QR (y el logo) en el crema del texto de la web (--text en main.css).
const QR_COLOR = "#f3ead0";
const QR_BACKGROUND = "#000";

const dialog = ref<HTMLDialogElement | null>(null);
const track = ref<HTMLElement | null>(null);
const current = ref(0);

const { result: settingsResult } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
const googleReviewUrl = useGoogleReviewUrl();
// Solo personal; se pide al abrir por primera vez.
const wifiEnabled = ref(false);
const { result: wifiResult, refetch: refetchWifi } = useQuery<{ wifiSettings: WifiSettings }>(WIFI_SETTINGS_QUERY, null, () => ({
  enabled: wifiEnabled.value,
  fetchPolicy: "cache-and-network",
}));

// El querubin de los sellos, para el centro del QR de la web (se carga al abrir).
const cherub = ref<QrLogo | null>(null);
async function loadCherub() {
  if (cherub.value) return;
  try {
    cherub.value = cherubLogo(await $fetch<string>("/sellos/querubin-oscuro.svg", { responseType: "text" }));
  } catch {
    // Sin el dibujo, el QR de la web sale sin logo.
  }
}

// La web del local es donde esta abierto el panel (la carta esta en su portada).
const origin = ref("");

interface Slide {
  id: string;
  title: string;
  hint: string;
  svg: string;
  caption: string;
  detail?: string;
}
const slides = computed<Slide[]>(() => {
  if (!origin.value) return [];
  const make = (text: string, logo: QrLogo | null) => qrSvg(text, { color: QR_COLOR, background: QR_BACKGROUND, logo });
  const list: Slide[] = [
    {
      id: "web",
      title: "Nuestra web y la carta",
      hint: "Escanéalo con la cámara del móvil",
      svg: make(`${origin.value}/`, cherub.value),
      caption: origin.value.replace(/^https?:\/\//, ""),
    },
  ];
  const instagram = settingsResult.value?.siteSettings.socialInstagram?.trim();
  if (instagram && /^https?:\/\//i.test(instagram)) {
    const handle = instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "");
    list.push({
      id: "instagram",
      title: "Síguenos en Instagram",
      hint: "Escanéalo con la cámara del móvil",
      svg: make(instagram, INSTAGRAM_LOGO),
      caption: handle && handle !== instagram ? `@${handle}` : instagram.replace(/^https?:\/\//, ""),
    });
  }
  if (googleReviewUrl.value) {
    list.push({
      id: "google",
      title: "Déjanos tu reseña en Google",
      hint: "Escanéalo con la cámara del móvil",
      svg: make(googleReviewUrl.value, GOOGLE_LOGO),
      caption: "¡Gracias por tu opinión!",
    });
  }
  const wifi = wifiResult.value?.wifiSettings;
  if (wifi?.ssid) {
    list.push({
      id: "wifi",
      title: "Conéctate al wifi",
      hint: "Escanéalo y el móvil se conecta solo",
      svg: make(wifiQrText(wifi.ssid, wifi.password), WIFI_LOGO),
      caption: `Red: ${wifi.ssid}`,
      // Escrita para quien no puede escanear (p. ej. con el portatil)
      detail: wifi.password ? `Contraseña: ${wifi.password}` : "Sin contraseña",
    });
  }
  return list;
});

function onScroll() {
  const el = track.value;
  if (!el || !el.clientWidth) return;
  current.value = Math.max(0, Math.min(slides.value.length - 1, Math.round(el.scrollLeft / el.clientWidth)));
}
function goTo(i: number) {
  const el = track.value;
  if (!el) return;
  el.scrollTo({ left: i * el.clientWidth, behavior: "smooth" });
}
function onKeydown(e: KeyboardEvent) {
  if (!dialog.value?.open) return;
  if (e.key === "ArrowLeft") goTo(current.value - 1);
  else if (e.key === "ArrowRight") goTo(current.value + 1);
}

async function open() {
  origin.value = window.location.origin;
  // La primera vez se activa la consulta; las siguientes se vuelve a pedir, por si gestion ha
  // cambiado el wifi con el panel ya abierto en la tablet.
  if (wifiEnabled.value) refetchWifi()?.catch(() => {});
  wifiEnabled.value = true;
  loadCherub();
  dialog.value?.showModal();
  // Siempre empieza por la web
  await nextTick();
  if (track.value) track.value.scrollLeft = 0;
  current.value = 0;
}
function close() {
  dialog.value?.close();
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));

defineExpose({ open, close });
</script>

<style scoped>
.qr-dialog {
  width: min(460px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: 1px solid rgba(243, 234, 208, 0.25);
  border-radius: 14px;
  background: #000;
  color: var(--text);
  overflow: hidden;
}
.qr-dialog:focus { outline: none; }
.qr-dialog::backdrop { background: rgba(0, 0, 0, 0.6); }
.qr-dialog-body { position: relative; padding: 14px 0 16px; }
.close {
  position: absolute;
  top: 6px;
  right: 6px;
  z-index: 1;
  width: 44px;
  height: 44px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 28px;
  line-height: 1;
  cursor: pointer;
}
.close:hover { color: var(--text); }

/* Carrusel: desplazamiento horizontal con imanes, una diapositiva por pantalla; se pasa deslizando */
.qr-track {
  display: flex;
  overflow-x: auto;
  scroll-snap-type: x mandatory;
  overscroll-behavior-x: contain;
  scrollbar-width: none;
}
.qr-track::-webkit-scrollbar { display: none; }
.qr-slide {
  flex: 0 0 100%;
  scroll-snap-align: center;
  scroll-snap-stop: always;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 0 22px;
  text-align: center;
}
.qr-title { margin: 4px 44px 0; font-size: 20px; color: var(--text); }
.qr-hint { margin: 0; font-size: 13px; color: var(--text-muted); }
/* Lo mas grande que quepa: ancho del dialogo y, en horizontal, el alto de la pantalla */
.qr {
  width: min(100%, calc(100dvh - 260px));
  aspect-ratio: 1;
  margin-top: 6px;
}
.qr :deep(svg) { display: block; width: 100%; height: 100%; }
.qr-caption { margin: 2px 0 0; font-size: 17px; font-weight: 700; color: var(--text); word-break: break-all; }
.qr-detail { margin: 0; font-size: 15px; color: var(--text); word-break: break-all; }

.qr-nav { display: flex; align-items: center; justify-content: center; gap: 14px; margin-top: 12px; }
.qr-arrow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border: 1px solid rgba(243, 234, 208, 0.3);
  border-radius: 50%;
  background: transparent;
  color: var(--text);
  cursor: pointer;
}
.qr-arrow:disabled { opacity: 0.3; cursor: default; }
.qr-dots { display: flex; gap: 8px; }
.qr-dot {
  width: 10px;
  height: 10px;
  padding: 0;
  border: 1px solid var(--text);
  border-radius: 50%;
  background: transparent;
  cursor: pointer;
}
.qr-dot.active { background: var(--text); }
</style>
