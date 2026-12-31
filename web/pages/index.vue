<template>
  <main class="container page-menu">
    <ClientOnly><NewYearFireworks v-if="christmas" /></ClientOnly>
    <header class="menu-hero">
      <h1 class="menu-title">Café de especialidad en La Candelaria, Medellín</h1>
      <HeroCarousel :extra-slide="instagramSlide" />
    </header>

    <div
      v-for="offer in bannerOffers"
      :key="offer.name"
      class="offer-banner"
      :class="{ upcoming: !offer.runningNow }"
      role="status"
    >
      <BadgePercent v-if="offer.runningNow" class="offer-banner-icon" :size="20" :stroke-width="2" aria-hidden="true" />
      <Clock v-else class="offer-banner-icon" :size="20" :stroke-width="2" aria-hidden="true" />
      <p class="offer-banner-text">
        <template v-if="offer.runningNow">
          <strong>¡Oferta en marcha! {{ offer.name }}</strong>
          <span>
            {{ offer.count }} {{ offer.count === 1 ? "producto rebajado" : "productos rebajados" }}<template v-if="offer.endsAt">
              hasta las {{ formatTime(offer.endsAt) }}</template>.
          </span>
        </template>
        <template v-else>
          <strong>Oferta: {{ offer.name }}</strong>
          <span>{{ offerSchedule(offer) }}. {{ nextStartLabel(offer) }}.</span>
        </template>
      </p>
      <button v-if="offer.runningNow && offer.categoryId" type="button" class="offer-banner-btn" @click="selectCategory(offer.categoryId)">
        Ver
      </button>
    </div>

    <PhotoAskNotice v-if="customer && showPhotos" />

    <InstagramPostCard v-if="instagramPost?.position === 'ARRIBA'" :post="instagramPost" class="home-instagram" />

    <p v-if="loading" class="muted">Cargando la carta…</p>
    <p v-else-if="error" class="muted">No se pudo cargar la carta. ¿Está la API en marcha?</p>

    <nav v-if="sections.length" ref="pillsNav" class="category-pills" aria-label="Categorías">
      <button
        v-for="category in sections"
        :key="category.id"
        type="button"
        class="pill"
        :class="{ active: shownCategoryId === category.id }"
        :data-cat-id="category.id"
        @click="selectCategory(category.id)"
      >
        <Heart v-if="category.id === FAVORITES_ID" :size="13" :stroke-width="2" class="pill-heart" aria-hidden="true" />
        {{ category.name }}
      </button>
    </nav>

    <section v-for="(category, c) in sections" :id="`cat-${category.id}`" :key="category.id" class="category">
      <h2 class="category-title">{{ category.name }}</h2>
      <div class="items">
        <article v-for="(item, i) in category.entries" :key="item.id" class="item" :class="[`size-${category.sizes[i]}`, { 'no-photo': showPhotos && !tileImage(item), 'text-only': !showPhotos }]" :style="category.tiles[i]" :title="item.description || undefined">
          <MenuPhoto
            v-if="showPhotos && tileImage(item)"
            :src="resolveImageUrl(tileImage(item))"
            :name="item.name"
            class="item-image"
            :loading="c === 0 && i < 6 ? 'eager' : 'lazy'"
            role="button"
            tabindex="0"
            @click="openProduct(item)"
            @keydown.enter="openProduct(item)"
          />
          <!-- Sin foto: la casilla invita a hacerla (con el sello, si las fotos
               dan sellos) y toda ella abre la ficha, que explica como -->
          <button
            v-else-if="showPhotos"
            type="button"
            class="item-open"
            :aria-label="`Ver ${item.name} (aún sin foto: puedes enviarnos la primera)`"
            @click="openProduct(item)"
          >
            <span class="invite-row">
              <Camera class="invite-icon" :stroke-width="1.8" aria-hidden="true" />
              <template v-if="maxPhotoStamps !== 0">+1<span class="stamp-mark" /></template>
            </span>
            <span class="invite-ask">¿Le haces la foto?</span>
          </button>
          <!-- En «Favoritos» no: el producto ya se ve en movimiento en su categoria -->
          <TileVideo v-if="showPhotos && item.tileVideo && category.id !== FAVORITES_ID" :src="resolveImageUrl(item.tileVideo.url) ?? ''" :paused="!!lightboxProduct" />
          <div class="item-info">
            <h3 class="item-name">{{ item.name }}</h3>
            <p v-if="item.description && (!showPhotos || (tileImage(item) && category.sizes[i] === 'GRANDE'))" class="item-desc">{{ item.description }}</p>
            <div class="price-row">
              <span v-if="item.offerPriceCents != null" class="item-price price on-offer">
                <s class="was">{{ menuPrice(item.priceCents) }}</s>
                <template v-if="category.prices[i].variants.length">
                  <span v-for="v in category.prices[i].variants" :key="v.id" class="variant"><span class="variant-name">{{ v.name }}</span> {{ menuPrice(v.cents) }}</span>
                </template>
                <template v-else>{{ menuPrice(item.offerPriceCents) }}</template>
                <span class="offer-tag">{{ item.offerName }}</span>
              </span>
              <!-- Dos versiones con distinto precio (jugo en agua o en leche): el de cada una -->
              <span v-else-if="category.prices[i].variants.length" class="item-price price variants">
                <span v-for="v in category.prices[i].variants" :key="v.id" class="variant"><span class="variant-name">{{ v.name }}</span> {{ menuPrice(v.cents) }}</span>
              </span>
              <span v-else class="item-price price" :title="abbreviated ? formatPrice(item.priceCents) : undefined">{{ item.sizes ? "desde " : "" }}{{ menuPrice(item.priceCents) }}</span>
              <span v-if="givesStamp(item)" class="stamp-mark" :title="stampTitle" role="img" :aria-label="stampTitle" />
              <span v-if="item.featured" class="featured-tag" title="Recomendado"><Star :size="10" :stroke-width="2.4" aria-hidden="true" /><span class="featured-text">Recomendado</span></span>
            </div>
            <p v-if="category.prices[i].extras.length" class="item-extras">
              <span v-for="e in category.prices[i].extras" :key="e.name">{{ e.name }}&nbsp;+{{ menuPrice(e.cents) }}</span>
            </p>
          </div>
          <button
            v-if="canOrder"
            class="add-btn"
            type="button"
            aria-label="Añadir al carrito"
            @click="onAdd(item)"
          >
            <Plus :size="14" :stroke-width="1.8" />
          </button>
          <button
            v-if="customer"
            class="fav-btn"
            :class="{ active: isFavorite(item) }"
            type="button"
            :aria-pressed="isFavorite(item)"
            :aria-label="isFavorite(item) ? `Quitar ${item.name} de favoritos` : `Añadir ${item.name} a favoritos`"
            @click="toggleFavorite(item)"
          >
            <Heart :size="14" :stroke-width="1.8" />
          </button>
          <!-- Foto generada con IA (aun sin una de verdad): sello arriba a la izquierda, junto al corazon si lo hay -->
          <span
            v-if="showPhotos && item.imageUrl && !item.tileVideo && !item.hasRealPhoto"
            class="ai-badge"
            title="Foto generada con IA"
            role="img"
            aria-label="Foto generada con IA"
          >
            <Sparkles :size="10" :stroke-width="2.2" aria-hidden="true" />IA
          </span>
        </article>
      </div>
    </section>

    <InstagramPostCard v-if="instagramPost?.position === 'FINAL'" :post="instagramPost" class="home-instagram home-instagram--end" />

    <div v-if="canOrder && cartCount" class="cart-bar">
      <span class="cart-summary">{{ cartCount }} {{ cartCount === 1 ? "producto" : "productos" }} · <span class="price">{{ formatPrice(totalCents) }}</span></span>
      <NuxtLink to="/carrito" class="button">Ver pedido</NuxtLink>
    </div>

    <ImageLightbox
      :url="lightboxUrl"
      :product="lightboxProduct"
      :has-prev="hasPrev"
      :has-next="hasNext"
      :direction="direction"
      @close="closeLightbox"
      @prev="goPrev"
      @next="goNext"
    />
  </main>
</template>

<script setup lang="ts">
import { BadgePercent, Camera, Clock, Heart, Plus, Sparkles, Star } from "lucide-vue-next";
import { useStoreTime } from "~/composables/useStoreTime";
import { useAuth } from "~/composables/useAuth";
import { useFavorites } from "~/composables/useFavorites";
import { useCart } from "~/composables/useCart";
import {
  SITE_SETTINGS_QUERY,
  type SiteSettings,
  useCustomerOrdering,
  useMaxPhotoStamps,
  useMenuPhotosEnabled,
  useMenuPriceFormat,
} from "~/composables/useSiteSettings";
import {
  MENU_QUERY,
  defaultCartOptions,
  menuEntries,
  priceNow,
  useMenuPrices,
  type MenuCategory,
  type MenuEntry,
  type MenuOffer,
} from "~/composables/useMenu";
import { bentoStyles, type TileSize } from "~/utils/bento";
import { tileExtras, tileVariants } from "~/utils/optionPrices";
import { useLightbox } from "~/composables/useLightbox";
import { useMenuSeo } from "~/composables/useSeo";
import { useImageUrl } from "~/composables/useImageUrl";
import ImageLightbox from "~/components/ImageLightbox.vue";
import InstagramPostCard from "~/components/InstagramPostCard.vue";
import PhotoAskNotice from "~/components/PhotoAskNotice.vue";
import type { HeroSlide } from "~/composables/useHeroSlides";
import { LATEST_INSTAGRAM_QUERY, type LatestInstagramPost } from "~/composables/useLatestInstagram";

const { result, loading, error, refetch } = useQuery<{ menu: MenuCategory[]; menuPricesChangeAt: string | null; menuOffers: MenuOffer[] }>(
  MENU_QUERY
);
const menu = computed(() => result.value?.menu ?? []);
const { add, cartCount, totalCents, lines: cartLines } = useCart();
// Ofertas por franja: la carta y el carrito cambian de precio solos al empezar o acabar una.
useMenuPrices(result, refetch, cartLines);
const canOrder = useCustomerOrdering();
// Desactivadas en la configuracion: sin fotos (ni vista ampliada), y la descripcion en su lugar.
const showPhotos = useMenuPhotosEnabled();
// 0: las fotos no dan sellos, y las casillas sin foto no lo prometen.
const maxPhotoStamps = useMaxPhotoStamps();
// Precios de la carta: normales o abreviados ("5,5k"), segun Configuracion > Carta.
const { menuPrice, abbreviated } = useMenuPriceFormat();
const { customer } = useAuth();

// Ultima publicacion de Instagram: si sale y donde, en Configuracion > Carta (la API da null si no).
const { result: instagramResult } = useQuery<{ latestInstagramPost: LatestInstagramPost | null }>(LATEST_INSTAGRAM_QUERY);
const christmas = useChristmas();
const instagramPost = computed(() => instagramResult.value?.latestInstagramPost ?? null);
/** En el carrusel es una diapositiva mas, con el principio del texto. */
const instagramSlide = computed<HeroSlide | null>(() => {
  const post = instagramPost.value;
  if (post?.position !== "CARRUSEL") return null;
  const text = Array.from(post.caption.replace(/\s+/g, " "));
  return {
    id: `instagram-${post.id}`,
    tag: "Instagram",
    title: "Lo último en Instagram",
    text: text.length > 110 ? `${text.slice(0, 110).join("").trimEnd()}…` : text.join("") || null,
    tone: "brown",
    linkUrl: post.permalink,
    linkLabel: `Ver en @${post.username}`,
    imageUrl: post.imageUrl,
    startDate: null,
    endDate: null,
    active: true,
    position: 0,
  };
});

// Productos que dan sello al pedirlos: solo en el modo «por producto» de Configuración (en los
// otros modos el sello va por pedido o por importe, no por producto). Sin categorías elegidas
// suman todos. Misma regla que stampsForOrder en api/src/modules/loyalty/listeners.ts.
const { result: settingsResult } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
const stampItemIds = computed(() => {
  const s = settingsResult.value?.siteSettings;
  if (s?.stampsMode !== "PRODUCTO") return new Set<string>();
  const categories = s.stampsCategoryIds ? new Set(s.stampsCategoryIds) : null;
  return new Set(menu.value.filter((c) => !categories || categories.has(c.id)).flatMap((c) => c.items.map((i) => i.id)));
});
useMenuSeo(menu, () => settingsResult.value?.siteSettings);
const givesStamp = (item: MenuEntry) => stampItemIds.value.has(item.id);
const stampTitle = computed(() => {
  const n = settingsResult.value?.siteSettings.stampsPerItem ?? 1;
  return n === 1 ? "Suma 1 sello a tu tarjeta" : `Suma ${n} sellos a tu tarjeta`;
});
const { isFavorite, toggleFavorite } = useFavorites();

// Con favoritos, una categoria "Favoritos" al principio (con su pildora) que los reune. Los
// favoritos solo se cargan en el navegador: hasta montar no se añade, para que el primer pintado
// coincida con el del servidor al hidratar.
const FAVORITES_ID = "favoritos";
const mounted = ref(false);
onMounted(() => (mounted.value = true));
const sections = computed(() => {
  // Sin las categorias vacias (p. ej. "Combos" mientras no haya ninguno disponible).
  const categories = menu.value
    .map((c) => ({ id: c.id, name: c.name, entries: menuEntries(c.items) }))
    .filter((c) => c.entries.length);
  const favorites = mounted.value ? categories.flatMap((c) => c.entries.filter((e) => isFavorite(e))) : [];
  const all = favorites.length ? [{ id: FAVORITES_ID, name: "Favoritos", entries: favorites }, ...categories] : categories;
  // Mosaico: cada producto ocupa lo que se le puso en Carta. En «Favoritos», todos igual.
  return all.map((c) => {
    const sizes = c.entries.map((e): TileSize => (c.id === FAVORITES_ID ? "NORMAL" : e.tileSize));
    const prices = c.entries.map((e) => ({ variants: tileVariants(e), extras: tileExtras(e) }));
    return { ...c, sizes, tiles: bentoStyles(sizes), prices };
  });
});

// Banners de ofertas: las que estan en marcha y las que empiezan en los proximos 7 dias (la carta
// se vuelve a pedir sola cuando una empieza o acaba). De las que estan en marcha, cuantos productos
// rebajan y la primera categoria con uno, para el boton "Ver"; si no rebajan nada, no salen.
const { formatTime, toStoreInput } = useStoreTime();
const bannerOffers = computed(() => {
  const rebajas = new Map<string, { count: number; categoryId: string | null }>();
  for (const category of menu.value) {
    for (const item of category.items) {
      if (item.offerPriceCents == null || !item.offerName) continue;
      const r = rebajas.get(item.offerName) ?? { count: 0, categoryId: null };
      r.count++;
      // La categoria solo si sale en la carta (sin las vacias, como "Combos" sin combos disponibles).
      if (!r.categoryId && sections.value.some((s) => s.id === category.id)) r.categoryId = category.id;
      rebajas.set(item.offerName, r);
    }
  }
  return (result.value?.menuOffers ?? [])
    .map((o) => ({ ...o, count: rebajas.get(o.name)?.count ?? 0, categoryId: rebajas.get(o.name)?.categoryId ?? null }))
    .filter((o) => !o.runningNow || o.count > 0);
});

const DAY_NAMES = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const joinEs = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} y ${parts.at(-1)}` : parts[0] ?? "");
/** "Todos los días de 08:00 a 11:00", "De lunes a viernes de …", "Los sábados y domingos de …", "hasta el 31 dic". */
function offerSchedule(o: MenuOffer) {
  const days = [...o.weekdays].sort();
  const key = days.join("");
  const daysText =
    key === "1234567"
      ? "Todos los días"
      : key === "12345"
        ? "De lunes a viernes"
        : `Los ${joinEs(days.map((d) => (d === 6 ? "sábados" : d === 7 ? "domingos" : DAY_NAMES[d - 1])))}`;
  const until = o.endDate ? `, hasta el ${formatDay(o.endDate)}` : "";
  return `${daysText} de ${o.from} a ${o.to}${until}`;
}
function formatDay(date: string) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString("es-ES", { timeZone: "UTC", day: "numeric", month: "long" });
}
/** "Empieza hoy a las 08:00", "mañana a las 08:00", "el sábado a las 08:00" (hora de la tienda). */
function nextStartLabel(o: MenuOffer) {
  if (!o.nextStartAt) return "";
  const start = toStoreInput(new Date(o.nextStartAt));
  const today = toStoreInput(new Date()).slice(0, 10);
  const toDay = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
  const days = Math.round((toDay(start) - toDay(today)) / 86_400_000);
  const weekday = new Date(toDay(start)).getUTCDay(); // 0 = domingo
  const when = days === 0 ? "hoy" : days === 1 ? "mañana" : days < 7 ? `el ${DAY_NAMES[(weekday + 6) % 7]}` : `el ${formatDay(start.slice(0, 10))}`;
  return `Empieza ${when} a las ${start.slice(11, 16)}`;
}

const activeCategoryId = ref<string | null>(null);
// En el SSR los watch no vuelven a correr cuando llega la carta, asi que activeCategoryId sigue a
// null: sin elegida, la primera. Servidor y navegador pintan asi la misma pildora activa.
const shownCategoryId = computed(() => activeCategoryId.value ?? sections.value[0]?.id ?? null);
const pillsNav = ref<HTMLElement | null>(null);
watch(
  sections,
  (val) => {
    if (val.length && !activeCategoryId.value) activeCategoryId.value = val[0].id;
  },
  { immediate: true }
);

// Si la píldora activa queda fuera del área visible del navbar horizontal, lo desplaza
// para centrarla.
function centerActivePill() {
  const container = pillsNav.value;
  if (!container || !activeCategoryId.value) return;
  const btn = container.querySelector<HTMLElement>(`[data-cat-id="${activeCategoryId.value}"]`);
  if (!btn) return;
  const btnLeft = btn.offsetLeft;
  const btnRight = btnLeft + btn.offsetWidth;
  const viewLeft = container.scrollLeft;
  const viewRight = viewLeft + container.clientWidth;
  if (btnLeft >= viewLeft && btnRight <= viewRight) return;
  const target = btnLeft - container.clientWidth / 2 + btn.offsetWidth / 2;
  container.scrollTo({ left: Math.max(0, target), behavior: "smooth" });
}

// Detecta qué categoría está visible bajo la barra sticky y marca su píldora como activa.
// (mismo offset que .category { scroll-margin-top })
const STICKY_OFFSET = 140;

let sectionEls: HTMLElement[] = [];
let suppressScrollSpy = false;
let suppressTimeout: ReturnType<typeof setTimeout> | null = null;
let scrollTicking = false;

function updateActiveFromScroll() {
  if (suppressScrollSpy || !sectionEls.length) return;
  let current = sectionEls[0];
  for (const el of sectionEls) {
    if (el.getBoundingClientRect().top - STICKY_OFFSET <= 0) {
      current = el;
    } else {
      break;
    }
  }
  activeCategoryId.value = current.id.replace("cat-", "");
}

function onScroll() {
  if (scrollTicking) return;
  scrollTicking = true;
  requestAnimationFrame(() => {
    updateActiveFromScroll();
    scrollTicking = false;
  });
}

if (import.meta.client) {
  watch(
    () => sections.value.map((s) => s.id).join(","),
    async () => {
      const val = sections.value;
      if (!val.length) return;
      await nextTick();
      sectionEls = val
        .map((category) => document.getElementById(`cat-${category.id}`))
        .filter((el): el is HTMLElement => !!el);
      // Fuerza un cambio real de valor: si el SSR y el cliente calcularon la misma
      // píldora activa, Vue no vuelve a pintar la clase tras la hidratación (mismatch
      // "check-only"), así que sin este reset la primera píldora podía quedar sin marcar.
      activeCategoryId.value = null;
      await nextTick();
      updateActiveFromScroll();
    },
    { immediate: true }
  );

  watch(activeCategoryId, async () => {
    await nextTick();
    centerActivePill();
  });

  onMounted(() => window.addEventListener("scroll", onScroll, { passive: true }));
  onBeforeUnmount(() => {
    window.removeEventListener("scroll", onScroll);
    if (suppressTimeout) clearTimeout(suppressTimeout);
  });
}

function selectCategory(id: string) {
  activeCategoryId.value = id;
  suppressScrollSpy = true;
  if (suppressTimeout) clearTimeout(suppressTimeout);
  document.getElementById(`cat-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  suppressTimeout = setTimeout(() => {
    suppressScrollSpy = false;
  }, 700);
}

function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}

const { lightboxUrl, lightboxProduct, hasPrev, hasNext, direction, openGallery, closeLightbox, goPrev, goNext } =
  useLightbox();
const { resolveImageUrl } = useImageUrl();
// Con video, su fotograma: asi al empezar no se cambia de una imagen a otra.
const tileImage = (item: MenuEntry) => item.tileVideo?.posterUrl ?? item.imageUrl;

// Lista plana de todos los productos (tambien los que no tienen foto: su ficha va sin ella), en el mismo orden en que aparecen en la
// carta (categoria a categoria). Es lo que permite el swipe / las flechas de la vista
// ampliada: navegar de un producto al siguiente sin volver al grid, cruzando categorias.
const navigableItems = computed(() =>
  menu.value.flatMap((category) =>
    menuEntries(category.items).map((item) => ({ url: resolveImageUrl(item.imageUrl) ?? null, product: item }))
  )
);

// Un cafe con varios tamanos abre su ficha para elegir cual; con las fotos desactivadas no hay ficha, asi que se
// anade el tamano mas economico (en el carrito se ve cual es).
function onAdd(item: MenuEntry) {
  if (item.sizes && showPhotos.value) return openProduct(item);
  const target = item.sizes ? { ...item, id: item.sizes[0].menuItemId, name: item.sizes[0].name } : item;
  add(
    { id: target.id, name: target.name, priceCents: item.sizes ? target.priceCents : priceNow(target), imageUrl: resolveImageUrl(item.imageUrl) },
    defaultCartOptions(target)
  );
}

function openProduct(item: any) {
  const resolvedUrl = resolveImageUrl(item.imageUrl);
  const startIndex = navigableItems.value.findIndex((entry) => entry.url === resolvedUrl && entry.product.id === item.id);
  openGallery(navigableItems.value, Math.max(startIndex, 0));
}
</script>

<style scoped>
.page-menu { padding-bottom: 24px; }

.menu-hero { margin-bottom: 4px; }
/* Una sola linea pequeña: dice que es y donde esta sin bajar la carta */
.menu-title { margin: 0 0 8px; font-size: 14px; line-height: 1.3; text-align: center; color: var(--text-muted); }

.offer-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 8px 0;
  padding: 10px 14px;
  border: 1px solid var(--accent);
  border-radius: 12px;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
}
.offer-banner.upcoming { border-color: var(--border-strong); background: var(--surface); color: var(--text); }
.offer-banner.upcoming .offer-banner-icon { color: var(--accent); }
.offer-banner-icon { flex: none; }
.offer-banner-text { flex: 1; min-width: 0; margin: 0; font-size: 13.5px; line-height: 1.35; }
.offer-banner-text strong { display: block; }
.offer-banner-btn {
  flex: none;
  padding: 6px 14px;
  border: none;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
}
.offer-banner-btn:hover { background: var(--accent-strong); }

.category-pills {
  position: sticky;
  top: 62px;
  z-index: 20;
  display: flex;
  gap: 8px;
  overflow-x: auto;
  margin: 0 -20px;
  padding: 18px 20px 10px;
  background: var(--bg);
  scrollbar-width: none;
}
.category-pills::-webkit-scrollbar { display: none; }
.pill {
  flex-shrink: 0;
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--text-muted);
  font-family: var(--font-sans);
  font-size: 13px;
  padding: 8px 16px;
  border-radius: 999px;
  white-space: nowrap;
  cursor: pointer;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.pill.active {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--bg);
  font-weight: 600;
}

.home-instagram { margin-top: 16px; }
.home-instagram--end { margin-top: 36px; }
.category { margin-top: 36px; scroll-margin-top: 140px; }
.category-title { margin-bottom: 14px; text-transform: uppercase; }

/* Mosaico de fotos. En el movil, 2 columnas de casillas algo mas bajas que anchas; desde 640px, 3 de
   casillas cuadradas (ver el @media del final). El sitio y lo que ocupa cada una (--area, --ratio =
   columnas / filas) los calcula utils/bento.ts */
.items {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 4px;
}
.item {
  position: relative;
  grid-area: var(--area);
  /* La proporcion da la altura de las filas; al estirarse, las de una misma fila quedan iguales */
  place-self: stretch;
  aspect-ratio: calc(var(--ratio) * 1.25);
  overflow: hidden;
  background: var(--surface-alt);
}
.item-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  cursor: zoom-in;
}
/* Casilla sin foto: un hueco de album por rellenar. El boton la cubre entera (el + y el corazon van
   por encima) y lleva la invitacion arriba; el nombre y el precio van abajo, como en las demas */
/* En el movil es tan alta como su contenido, asi una fila entera sin fotos ocupa menos; junto a una
   foto, se estira hasta igualarla */
.item.no-photo { display: flex; flex-direction: column; aspect-ratio: auto; background: var(--accent-soft); }
.item-open {
  flex: 1;
  min-height: 62px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  padding: 10px 0 0;
  border: none;
  background: transparent;
  color: var(--on-accent-soft);
  font: inherit;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.15;
  cursor: pointer;
}
.item-open::after { content: ""; position: absolute; inset: 0; border: 1.5px dashed var(--accent); opacity: 0.6; }
.invite-row { display: flex; align-items: center; gap: 2px; }
.invite-icon { flex: none; width: 20px; height: 20px; }
/* Atenuada, para que destaquen el nombre y el precio (en blanco) */
.invite-row, .invite-ask { opacity: 0.65; }
.item.no-photo .item-info { position: relative; padding: 4px 10px 9px; background: none; color: #fff; }
.item-open:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.item-info {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 26px 10px 9px;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.75), transparent);
  color: #fff;
  pointer-events: none;
}
/* Fotos desactivadas: el nombre y el precio ocupan el tile */
.item.text-only .item-info {
  inset: 0;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  text-align: center;
  padding: 10px;
  background: none;
  color: var(--text);
}
.item-name {
  margin: 0;
  font-size: 14px;
  line-height: 1.25;
  /* Nombre completo, sin recortar: ocupa las líneas que haga falta y una palabra
     demasiado larga para el tile se parte (con guion en español) en vez de salirse */
  overflow-wrap: anywhere;
  hyphens: auto;
  /* Blanco sobre la foto (lo pone .item-info); sin foto, el color de texto normal */
  color: inherit;
  font-weight: 800;
}
.item-desc {
  margin: 4px 0 6px;
  font-size: 11px;
  line-height: 1.3;
  color: var(--text-muted);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.item-price { font-size: 14px; font-weight: 600; white-space: nowrap; }
.item-price.on-offer { display: inline-flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px; white-space: normal; }
.item-price .was { font-weight: 400; opacity: 0.65; }
/* Con dos versiones, cada una con su precio; si no caben en una fila, una debajo de otra */
.item-price.variants { display: inline-flex; flex-wrap: wrap; gap: 0 10px; min-width: 0; }
.variant { white-space: nowrap; }
.variant-name { font-size: 0.86em; font-weight: 500; }
/* Opciones con recargo (leche de avena, chantilly): en pequeño, debajo del precio */
.item-extras { display: flex; flex-wrap: wrap; gap: 0 8px; margin: 2px 0 0; font-size: 11px; line-height: 1.3; opacity: 0.9; }
.item.text-only .item-extras { justify-content: center; color: var(--text-muted); }
/* Precio y, si el producto esta destacado, la pastilla a su derecha */
.price-row { display: flex; align-items: center; gap: 4px; }
.item.text-only .price-row { justify-content: center; }
/* Casillas mas grandes: letra a su medida y, en las de 2 x 2, la descripcion */
.size-ANCHO .item-name { font-size: 17px; }
.size-GRANDE .item-name { font-size: 22px; line-height: 1.15; }
.size-ANCHO .item-price, .size-GRANDE .item-price { font-size: 16px; }
.item:not(.text-only) .item-desc { max-width: 46ch; margin: 4px 0; font-size: 13px; color: inherit; opacity: 0.85; -webkit-line-clamp: 2; }
.size-GRANDE:not(.text-only) .item-info { padding: 48px 14px 12px; }
/* Destacado (ingenieria de carta): pastilla en la esquina inferior derecha del tile,
   en la misma fila que el precio y en el color de la marca */
/* Da sello al pedirlo: el mismo querubin de la tarjeta de sellos (--stamp-img, ver main.css),
   pequeño junto al precio para no añadir altura al tile */
.stamp-mark {
  flex-shrink: 0;
  width: 11px;
  height: 15px;
  background: var(--stamp-img) center / contain no-repeat;
}
.price-row .featured-tag { margin-left: auto; }
.featured-tag {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  pointer-events: none;
  line-height: 1;
  padding: 3px 7px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}
.featured-tag svg { display: block; flex-shrink: 0; fill: currentColor; }
.featured-text { display: block; line-height: 1; }
/* En movil el tile mide ~180 px: el texto no siempre cabe junto al precio, queda solo la estrella */
@media (max-width: 639px) {
  .featured-tag { padding: 3px 5px; }
  .item:not(.size-ANCHO, .size-GRANDE) .featured-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
}
.item.text-only .featured-tag { position: absolute; right: 6px; bottom: 6px; }
.offer-tag {
  padding: 1px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.02em;
}
.item.text-only .item-price { color: var(--accent); }

/* Corazon de favorito, arriba a la izquierda (el + de añadir va a la derecha) */
.fav-btn {
  position: absolute;
  top: 6px;
  left: 6px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: var(--surface);
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}
.fav-btn.active { background: var(--danger); color: var(--bg); }
.fav-btn.active svg { fill: currentColor; }
.fav-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.pill-heart { vertical-align: -2px; margin-right: 2px; }

/* Sello «IA» sobre las fotos generadas con IA: arriba a la izquierda, o junto al corazon */
.ai-badge {
  position: absolute;
  top: 11px;
  left: 6px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px 6px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1;
  pointer-events: none;
  backdrop-filter: blur(2px);
}
.fav-btn + .ai-badge { left: 44px; }

.add-btn {
  position: absolute;
  top: 6px;
  right: 6px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: none;
  background: var(--accent);
  color: var(--bg);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
}

@media (min-width: 640px) {
  .items { grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .item, .item.no-photo { grid-area: var(--area-wide); aspect-ratio: var(--ratio-wide); }
  .size-ANCHO .item-name { font-size: 18px; }
  .size-GRANDE .item-name { font-size: 26px; }
  .size-ANCHO .item-price, .size-GRANDE .item-price { font-size: 17px; }
  .item-desc { font-size: 13px; -webkit-line-clamp: 4; }
  .item-info { padding: 32px 12px 10px; }
  .item.no-photo .item-info { padding: 6px 12px 10px; }
  .item-open { min-height: 0; container-type: size; gap: 6px; padding-top: 7px; font-size: 14px; }
  .invite-row { gap: 4px; }
  .invite-icon { width: 28px; height: 28px; }
  /* Si el nombre deja poco sitio, la invitacion en una linea y, con menos aun, sin la camara */
  @container (max-height: 44px) { .invite-ask { font-size: 10px; white-space: nowrap; } }
  @container (max-height: 32px) { .invite-row { display: none; } }
  .add-btn { width: 34px; height: 34px; top: 8px; right: 8px; }
  .fav-btn { width: 34px; height: 34px; top: 8px; left: 8px; }
  .featured-tag { font-size: 11px; padding: 4px 8px; }
  .ai-badge { top: 14px; left: 8px; font-size: 11px; }
  .fav-btn + .ai-badge { left: 48px; }
  .item.text-only .featured-tag { right: 8px; bottom: 8px; }
}

.cart-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  transform: translateY(var(--viewport-bottom-gap, 0px)); /* plugins/viewport-bottom.client.ts */
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  background: var(--surface-alt);
  border-top: 1px solid var(--border-strong);
  padding: 14px 20px calc(14px + env(safe-area-inset-bottom, 0px));
}
.cart-summary { font-size: 14px; color: var(--text); }
.cart-bar .button { text-decoration: none; }
</style>
