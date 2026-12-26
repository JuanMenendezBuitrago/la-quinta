<template>
  <!-- El local, para quien aun no lo conoce: donde esta, horario y servicios. Direccion, horario y
       telefono salen de Configuracion; las fotos son las del perfil de Google (public/local). -->
  <main class="container page-visit">
    <header class="hero">
      <img class="hero-photo" src="/local/rotulo.webp" alt="El rótulo y la entrada de La Quintaesencia" width="1280" height="854" fetchpriority="high" />
      <p class="eyebrow">Café y conversa</p>
      <h1>Visítanos en La Candelaria</h1>
      <p class="lead">Café de especialidad en el centro de Medellín, para tomarlo con calma.</p>
      <p v-if="openStatus" class="status" :class="{ open: openStatus.open }" role="status">{{ openStatus.text }}</p>
      <p class="actions">
        <a v-if="isWebUrl(settings?.addressMapUrl)" :href="settings!.addressMapUrl!" class="button" target="_blank" rel="noopener">
          <MapPin :size="16" aria-hidden="true" />Cómo llegar
        </a>
        <a v-if="isWebUrl(settings?.socialWhatsapp)" :href="settings!.socialWhatsapp!" class="button secondary" target="_blank" rel="noopener">
          <MessageCircle :size="16" aria-hidden="true" />WhatsApp
        </a>
        <NuxtLink to="/" class="button secondary"><BookOpen :size="16" aria-hidden="true" />La carta</NuxtLink>
      </p>
    </header>

    <section class="card place">
      <img src="/local/esquina.webp" alt="La esquina de La Quintaesencia vista desde la calle" width="800" height="1000" loading="lazy" />
      <div>
        <h2>Dónde estamos</h2>
        <address v-if="settings?.address">{{ settings.address }}</address>
        <p>Nos encuentras en la esquina, en los bajos de un edificio con balcones.</p>
        <template v-if="settings?.schedule?.length">
          <h2>Horario</h2>
          <ul class="hours">
            <li v-for="line in settings.schedule" :key="line.label"><strong>{{ line.label }}</strong> {{ line.hours }}</li>
          </ul>
        </template>
        <template v-if="settings?.phone">
          <h2>Teléfono</h2>
          <p><a :href="`tel:${settings.phone.replace(/\s+/g, '')}`">{{ settings.phone }}</a></p>
        </template>
      </div>
    </section>

    <section class="card">
      <h2>Bueno saber</h2>
      <ul class="facts">
        <li v-for="fact in FACTS" :key="fact.title">
          <span class="fact-icon" aria-hidden="true"><component :is="fact.icon" :size="19" /></span>
          <span><strong>{{ fact.title }}</strong>{{ fact.text }}</span>
        </li>
      </ul>
    </section>

    <section>
      <h2>El local y nuestro café</h2>
      <p>Espresso, café filtrado y algo horneado para acompañar, en la barra o en una mesa.</p>
      <div class="gallery">
        <img v-for="photo in PHOTOS" :key="photo.src" :src="photo.src" :alt="photo.alt" width="800" height="1200" loading="lazy" />
      </div>
    </section>
  </main>
</template>

<script setup lang="ts">
import { Accessibility, Banknote, BookOpen, MapPin, MessageCircle, PawPrint, Wifi } from "lucide-vue-next";
import { SITE_SETTINGS_QUERY, type SiteSettings } from "~/composables/useSiteSettings";
import { firstPickupSlot, useStoreTime } from "~/composables/useStoreTime";
import { useCafeData, usePageSeo } from "~/composables/useSeo";

// Tambien van en la ficha para buscadores (cafeData en useSeo.ts): cambiarlos en los dos sitios.
const FACTS = [
  { icon: PawPrint, title: "Pet friendly", text: "Tu perro puede entrar contigo." },
  { icon: Wifi, title: "Wifi", text: "Para nuestros clientes." },
  { icon: Banknote, title: "Pagos", text: "En efectivo o por transferencia." },
  { icon: Accessibility, title: "Accesible", text: "Se puede entrar en silla de ruedas." },
];

const PHOTOS = [
  { src: "/local/barra.webp", alt: "Un café con leche en la barra, con clientes conversando al fondo" },
  { src: "/local/filtrado.webp", alt: "Preparación de un café filtrado" },
  { src: "/local/espresso.webp", alt: "Leche vaporizada en la máquina de espresso" },
  { src: "/local/mesa.webp", alt: "Un croissant y una porción de torta en una mesa del local" },
];

const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
const settings = computed(() => result.value?.siteSettings);

function isWebUrl(value: unknown): value is string {
  return typeof value === "string" && /^https?:\/\//i.test(value.trim());
}

// «Abierto ahora»: solo en el navegador (el HTML del servidor puede verse mas tarde) y al dia.
const { toStoreInput } = useStoreTime();
const now = ref<string | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  const tick = () => (now.value = toStoreInput(new Date()));
  tick();
  timer = setInterval(tick, 30_000);
});
onUnmounted(() => clearInterval(timer));

const DAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const dayMs = (value: string) => Date.parse(`${value.slice(0, 10)}T00:00:00Z`);
const openStatus = computed(() => {
  const hours = settings.value?.openingHours;
  if (!now.value || !hours?.length) return null;
  const weekday = new Date(dayMs(now.value)).getUTCDay() || 7;
  const time = now.value.slice(11);
  const today = hours.find((h) => h.weekday === weekday);
  if (today && time >= today.open && time < today.close) return { open: true, text: `Abierto ahora · hasta las ${today.close}` };
  // Ya cerrado hoy: la siguiente apertura se busca desde el final del dia.
  const from = today && time >= today.close ? `${now.value.slice(0, 10)}T23:59` : now.value;
  const next = firstPickupSlot(from, hours);
  if (!next) return null;
  const days = Math.round((dayMs(next) - dayMs(now.value)) / 86_400_000);
  const when = days === 0 ? "hoy" : days === 1 ? "mañana" : `el ${DAYS[new Date(dayMs(next)).getUTCDay()]}`;
  return { open: false, text: `Cerrado ahora · abrimos ${when} a las ${next.slice(11)}` };
});

usePageSeo(
  "Visítanos en La Candelaria, Medellín",
  "Cafetería de especialidad en La Candelaria, centro de Medellín: dirección, horario y cómo llegar. Pet friendly, con wifi y accesible en silla de ruedas."
);
useCafeData(settings);
</script>

<style scoped>
.page-visit { max-width: 720px; padding-bottom: 60px; display: flex; flex-direction: column; gap: 20px; }
.hero-photo { display: block; width: 100%; height: auto; aspect-ratio: 3 / 2; object-fit: cover; border-radius: 14px; margin-bottom: 18px; }
.hero h1 { margin: 4px 0 10px; }
.lead { font-size: 16px; line-height: 1.55; color: var(--text-muted); margin: 0; }
.status { display: flex; align-items: center; gap: 8px; margin: 12px 0 0; font-size: 14px; font-weight: 600; }
.status::before { content: ""; width: 9px; height: 9px; border-radius: 50%; background: var(--text-muted); }
.status.open::before { background: var(--accent); }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin: 16px 0 0; }
.actions .button { text-decoration: none; }

h2 { font-size: 17px; margin: 0 0 6px; }
p, li, address { font-size: 14.5px; line-height: 1.6; }
section > p { margin: 0; }
address { font-style: normal; }

.place { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: center; }
.place img { display: block; width: 100%; height: auto; border-radius: 10px; }
.place p { margin: 6px 0 0; }
.place h2:not(:first-child) { margin-top: 18px; }
.place a { color: inherit; }
.hours { list-style: none; margin: 0; padding: 0; }

.facts { list-style: none; margin: 10px 0 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.facts li { display: flex; gap: 12px; align-items: center; line-height: 1.4; }
.facts strong { display: block; }
.fact-icon {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent-strong);
}

.gallery { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 12px; }
.gallery img { display: block; width: 100%; height: auto; border-radius: 10px; }

@media (max-width: 560px) {
  .place { grid-template-columns: 1fr; }
  .place img { aspect-ratio: 4 / 3; object-fit: cover; object-position: bottom; }
  .facts { grid-template-columns: 1fr; }
  .gallery { grid-template-columns: 1fr 1fr; }
}
</style>
