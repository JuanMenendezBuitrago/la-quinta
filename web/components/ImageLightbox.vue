<template>
  <Teleport to="body">
    <Transition name="lightbox-fade">
      <div v-if="url || product" class="lightbox" @click="$emit('close')">
        <button class="lightbox-close" type="button" aria-label="Cerrar" @click.stop="$emit('close')">
          <X :size="18" :stroke-width="1.6" />
        </button>

        <button
          v-if="hasPrev"
          class="lightbox-nav lightbox-nav-prev"
          type="button"
          aria-label="Producto anterior"
          @click.stop="$emit('prev')"
        >
          <ChevronLeft :size="20" :stroke-width="1.8" />
        </button>
        <button
          v-if="hasNext"
          class="lightbox-nav lightbox-nav-next"
          type="button"
          aria-label="Producto siguiente"
          @click.stop="$emit('next')"
        >
          <ChevronRight :size="20" :stroke-width="1.8" />
        </button>

        <div class="lightbox-card" @click.stop @touchstart.passive="onTouchStart" @touchend.passive="onTouchEnd">
          <Transition :name="direction === -1 ? 'slide-prev' : 'slide-next'" mode="out-in">
            <div :key="`${product?.id ?? ''}|${url ?? ''}`" class="lightbox-page">
              <!-- Videos (solo del personal): se reproducen en el sitio de la foto -->
              <video
                v-if="shownPhoto?.mediaType === 'VIDEO'"
                :key="shownPhoto.id"
                :src="shownPhoto.src"
                :poster="shownPhoto.poster ?? undefined"
                class="lightbox-image"
                controls
                autoplay
                playsinline
              />
              <!-- Foto de un producto: llena el hueco (recortando lo que sobre) en vez de dejar franjas negras.
                   Recibos y fotos sueltas (sin producto) se ven enteras. -->
              <img v-else-if="shownPhoto || url" :src="shownPhoto ? shownPhoto.src : url!" alt="" class="lightbox-image" :class="{ 'lightbox-image--fill': product }" />
              <!-- Producto sin foto: un hueco con una camara (abajo se invita a mandar la primera) -->
              <div v-else class="lightbox-noimage" aria-hidden="true">
                <Camera :size="40" :stroke-width="1.4" />
                <span>Aún sin foto</span>
              </div>
              <!-- Foto principal generada con IA: el mismo sello que en la casilla de la carta -->
              <span
                v-if="url && !shownPhoto && product?.hasRealPhoto === false"
                class="ai-badge"
                title="Foto generada con IA"
                role="img"
                aria-label="Foto generada con IA"
              >
                <Sparkles :size="12" :stroke-width="2.2" aria-hidden="true" />IA
              </span>
              <!-- Mirando otra foto: quien la hizo (si es de cliente o del personal) y volver a la principal -->
              <p v-if="shownPhoto" class="customer-photo-caption">
                <template v-if="!shownPhoto.id.startsWith('extra:')">{{ shownPhoto.mediaType === "VIDEO" ? "Vídeo" : "Foto" }} de {{ shownPhoto.authorLabel ?? "un cliente" }}</template>
                <button type="button" class="link-button" @click="shownPhoto = null">{{ shownPhoto.id.startsWith("extra:") ? "Ver la foto principal" : "Ver la foto del producto" }}</button>
              </p>

              <div v-if="product" class="lightbox-info">
                <div class="lightbox-heading">
                  <h3 class="lightbox-name">{{ product.name }}</h3>
                  <span class="lightbox-price price" :title="abbreviated ? formatPrice(unitPriceCents) : undefined">{{ menuPrice(unitPriceCents) }}</span>
                  <button
                    v-if="customer"
                    class="lightbox-fav"
                    :class="{ active: isFavorite(product) }"
                    type="button"
                    :aria-pressed="isFavorite(product)"
                    :aria-label="isFavorite(product) ? `Quitar ${product.name} de favoritos` : `Añadir ${product.name} a favoritos`"
                    @click="toggleFavorite(product)"
                  >
                    <Heart :size="16" :stroke-width="1.8" />
                  </button>
                </div>
                <p v-if="product.description" class="lightbox-desc">{{ product.description }}</p>
                <!-- Foto principal generada con IA, o ninguna (y no se esta mirando otra de la tira): se
                     invita a mandar una de verdad, que es como se van poniendo. Con sello si las fotos dan sellos. -->
                <div v-if="photoInvite" class="ai-photo-note">
                  <Camera class="ai-photo-icon" :size="18" :stroke-width="1.8" aria-hidden="true" />
                  <p>
                    <strong>{{ photoInvite.title }}</strong> {{ photoInvite.ask }} Pide {{ product.name }}, hazle una
                    foto y envíanosla desde <NuxtLink to="/cuenta">Mi cuenta</NuxtLink>.
                    <template v-if="maxPhotoStamps !== 0">
                      Si la publicamos en la carta, te ganas un sello de regalo.
                      <NuxtLink to="/ganar">Cómo funciona</NuxtLink>
                    </template>
                    <template v-else>Si la publicamos, saldrá aquí en la carta.</template>
                  </p>
                </div>
                <!-- Mas fotos del producto y de clientes aprobadas: un toque la muestra arriba, en grande -->
                <div v-if="customerPhotos.length" class="customer-photos">
                  <span class="lightbox-qty-label">Más fotos</span>
                  <!-- Deslizar la tira no debe pasar de producto (el swipe de la ficha) -->
                  <div class="customer-photo-strip" @touchstart.passive.stop @touchend.passive.stop>
                    <button
                      v-for="p in customerPhotos"
                      :key="p.id"
                      type="button"
                      class="customer-photo-thumb"
                      :class="{ active: shownPhoto?.id === p.id }"
                      :aria-label="`Ver ${p.mediaType === 'VIDEO' ? 'vídeo' : 'foto'} de ${p.authorLabel ?? 'un cliente'}`"
                      @click="shownPhoto = p"
                    >
                      <img v-if="p.mediaType !== 'VIDEO' || p.poster" :src="p.mediaType === 'VIDEO' ? p.poster! : p.src" alt="" loading="lazy" />
                      <span v-if="p.mediaType === 'VIDEO'" class="play-badge" aria-hidden="true"><Play :size="16" :stroke-width="2" fill="currentColor" /></span>
                    </button>
                  </div>
                </div>
                <!-- Bolsas de cafe en grano: la ficha del cafe -->
                <dl v-if="coffeeFacts.length" class="coffee-facts">
                  <template v-for="fact in coffeeFacts" :key="fact.label">
                    <dt>{{ fact.label }}</dt>
                    <dd>{{ fact.value }}</dd>
                  </template>
                </dl>
                <p v-if="product.allergens?.length" class="lightbox-allergens">
                  Alérgenos: {{ product.allergens.join(", ") }}
                </p>
                <!-- Cafe en grano con varios tamanos: se anade el producto del tamano elegido -->
                <div v-if="canOrder && product.sizes" class="lightbox-modifier">
                  <span class="lightbox-qty-label">Tamaño</span>
                  <div class="modifier-chips" role="radiogroup" aria-label="Tamaño">
                    <button
                      v-for="s in product.sizes"
                      :key="s.menuItemId"
                      type="button"
                      role="radio"
                      :aria-checked="target?.id === s.menuItemId"
                      :class="{ active: target?.id === s.menuItemId }"
                      @click="sizeId = s.menuItemId"
                    >
                      {{ s.label }}<span class="chip-delta"> {{ menuPrice(s.priceCents) }}</span>
                    </button>
                  </div>
                </div>
                <!-- Personalizaciones (p. ej. Leche): viene marcada la de la receta -->
                <div v-for="m in canOrder ? shownChoice : []" :key="m.group.id" class="lightbox-modifier">
                  <span class="lightbox-qty-label">{{ modifierLabel(m) }}</span>
                  <div class="modifier-chips" role="radiogroup" :aria-label="modifierLabel(m)">
                    <button
                      v-if="m.group.minSelect === 0"
                      type="button"
                      role="radio"
                      :aria-checked="!selected[m.group.id]"
                      :class="{ active: !selected[m.group.id] }"
                      @click="choose(m.group.id, '')"
                    >
                      Ninguna
                    </button>
                    <button
                      v-for="o in m.group.options"
                      :key="o.id"
                      type="button"
                      role="radio"
                      :aria-checked="selected[m.group.id] === o.id"
                      :class="{ active: selected[m.group.id] === o.id }"
                      @click="choose(m.group.id, o.id)"
                    >
                      {{ o.name }}<span v-if="o.priceDeltaCents" class="chip-delta"> +{{ menuPrice(o.priceDeltaCents) }}</span>
                    </button>
                  </div>
                </div>
                <!-- Sin pedidos desde la web: las mismas opciones, solo para consultar lo que cuestan -->
                <template v-if="!canOrder">
                  <div v-for="g in optionPrices" :key="g.id" class="option-prices">
                    <span class="lightbox-qty-label">{{ g.label }}</span>
                    <ul>
                      <li v-for="o in g.options" :key="o.id">
                        <span>{{ o.name }}</span>
                        <span v-if="!o.isExtra || o.cents" class="price">{{ o.isExtra ? "+" : "" }}{{ menuPrice(o.cents) }}</span>
                        <span v-else class="option-included">sin recargo</span>
                      </li>
                    </ul>
                  </div>
                </template>
                <div v-if="canOrder" class="lightbox-qty-row">
                  <span class="lightbox-qty-label">Cantidad en el pedido</span>
                  <div class="qty">
                    <button class="qty-btn" type="button" aria-label="Quitar una unidad" :disabled="quantity === 0" @click="decrease">−</button>
                    <span class="qty-value">{{ quantity }}</span>
                    <button class="qty-btn" type="button" aria-label="Añadir una unidad" :disabled="missing.length > 0" @click="increase">+</button>
                  </div>
                </div>
                <button v-if="canOrder" class="button lightbox-add" type="button" :disabled="missing.length > 0" @click="onAddClick">
                  {{ justAdded ? "Añadido ✓" : missing.length ? `Elige ${missing[0].group.name.toLowerCase()}` : "Añadir al pedido" }}
                </button>
              </div>
            </div>
          </Transition>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<script setup lang="ts">
import { Camera, ChevronLeft, ChevronRight, Heart, Play, Sparkles, X } from "lucide-vue-next";
import { useAuth } from "~/composables/useAuth";
import { useFavorites } from "~/composables/useFavorites";
import { cartLineKey, useCart } from "~/composables/useCart";
import {
  ROAST_LABELS,
  activeModifiers,
  cartOption,
  defaultCartOptions,
  missingModifiers,
  modifierLabel,
  syncComboOptions,
  priceNow,
} from "~/composables/useMenu";
import { useCustomerOrdering, useMaxPhotoStamps, useMenuPriceFormat } from "~/composables/useSiteSettings";
import type { LightboxProduct } from "~/composables/useLightbox";
import { groupPrices } from "~/utils/optionPrices";
import { gql } from "graphql-tag";
import { useImageUrl } from "~/composables/useImageUrl";

const props = withDefaults(
  defineProps<{
    url: string | null;
    product?: LightboxProduct | null;
    hasPrev?: boolean;
    hasNext?: boolean;
    direction?: 1 | -1;
  }>(),
  { direction: 1 }
);
const emit = defineEmits<{ (e: "close"): void; (e: "prev"): void; (e: "next"): void }>();

const { customer } = useAuth();
const { isFavorite, toggleFavorite } = useFavorites();
// El corazon de favorito solo se muestra con sesion iniciada.

// Gesto de swipe horizontal para pasar de producto sin volver a la lista. Se mide en
// touchstart/touchend (no se sigue el dedo en vivo) para no interferir con el scroll
// vertical de la tarjeta de info en pantallas pequeñas.
const SWIPE_THRESHOLD = 45;
let touchStartX = 0;
let touchStartY = 0;

function onTouchStart(event: TouchEvent) {
  const touch = event.touches[0];
  touchStartX = touch.clientX;
  touchStartY = touch.clientY;
}

function onTouchEnd(event: TouchEvent) {
  const touch = event.changedTouches[0];
  const deltaX = touch.clientX - touchStartX;
  const deltaY = touch.clientY - touchStartY;
  if (Math.abs(deltaX) < SWIPE_THRESHOLD || Math.abs(deltaX) < Math.abs(deltaY)) return;
  if (deltaX < 0) emit("next");
  else emit("prev");
}

const { lines, add, setQuantity } = useCart();

const coffeeFacts = computed(() => {
  const c = props.product?.coffee;
  if (!c) return [];
  return [
    { label: "Origen", value: c.origin },
    { label: "Variedad", value: c.variety },
    { label: "Proceso", value: c.process?.name },
    { label: "Altitud", value: c.altitudeMasl ? `${c.altitudeMasl.toLocaleString("es-CO")} m s. n. m.` : null },
    { label: "Tueste", value: c.roastLevel ? ROAST_LABELS[c.roastLevel] : null },
    { label: "Notas", value: c.tastingNotes.length ? c.tastingNotes.join(", ") : null },
  ].filter((f) => f.value);
});
const canOrder = useCustomerOrdering();
// 0: las fotos no dan sellos (Configuracion); entonces el aviso de la foto no los promete.
const maxPhotoStamps = useMaxPhotoStamps();

// Cafe en grano con varios tamanos: el producto que se pide es el del tamano elegido (al abrir,
// el mas economico). En el resto de productos, el propio producto.
const sizeId = ref("");
watch(
  () => props.product?.id,
  () => (sizeId.value = props.product?.sizes?.[0]?.menuItemId ?? ""),
  { immediate: true }
);
const target = computed(() => {
  const product = props.product;
  const size = product?.sizes?.find((s) => s.menuItemId === sizeId.value);
  return size && product ? { ...product, id: size.menuItemId, name: size.name, priceCents: size.priceCents } : product;
});

// Fotos de clientes aprobadas del producto: se piden al abrir su ficha, no para toda la carta.
const PRODUCT_PHOTOS = gql`
  query ProductPhotos($menuItemId: ID!) {
    productPhotos(menuItemId: $menuItemId, limit: 12) {
      id
      url
      mediaType
      posterUrl
      authorLabel
    }
  }
`;
const { resolveImageUrl } = useImageUrl();
const { result: photosResult } = useQuery<{
  productPhotos: { id: string; url: string; mediaType: "FOTO" | "VIDEO"; posterUrl: string | null; authorLabel: string | null }[];
}>(
  PRODUCT_PHOTOS,
  () => ({ menuItemId: target.value?.id ?? "" }),
  () => ({ enabled: (!!props.url || !!props.product) && !!target.value?.id })
);
// Primero las demas fotos del producto puestas en Carta (a nombre del local), luego las de clientes.
const customerPhotos = computed(() => [
  ...(props.product?.extraImageUrls ?? []).map((url) => ({
    id: `extra:${url}`,
    url,
    mediaType: "FOTO" as const,
    posterUrl: null,
    authorLabel: "La Quinta",
    src: resolveImageUrl(url) ?? url,
    poster: null as string | null,
  })),
  ...(photosResult.value?.productPhotos ?? []).map((p) => ({ ...p, src: resolveImageUrl(p.url) ?? p.url, poster: resolveImageUrl(p.posterUrl) })),
]);
// La foto de cliente que se esta mirando en grande; al cambiar de producto, vuelve la del local.
const shownPhoto = ref<(typeof customerPhotos.value)[number] | null>(null);
watch(() => props.product?.id, () => (shownPhoto.value = null));

// Invitacion a mandar una foto: si el producto no tiene ninguna, o la suya es de IA.
const photoInvite = computed(() => {
  if (!props.product || shownPhoto.value) return null;
  if (!props.url) return { title: "¡Ups, este todavía no tiene foto!", ask: "¿Te animas a ser quien le ponga cara?" };
  if (props.product.hasRealPhoto === false) return { title: "Psst… esta foto no es real: la hizo una IA.", ask: "¿Nos ayudas a que lo sea?" };
  return null;
});

// Opcion elegida en cada grupo de una sola opcion; al pasar a otro producto vuelve a la de su receta.
const singleChoice = computed(() => (props.product?.modifiers ?? []).filter((m) => m.group.maxSelect === 1));
const selected = ref<Record<string, string>>({});
watch(
  () => props.product?.id,
  () => {
    selected.value = Object.fromEntries(defaultCartOptions(props.product ?? {}).map((o) => [o.groupId, o.id]));
  },
  { immediate: true }
);
function optionsOf(choice: Record<string, string>) {
  return singleChoice.value.flatMap((m) => {
    const option = choice[m.group.id] ? cartOption(m, choice[m.group.id]) : null;
    return option ? [option] : [];
  });
}
const chosenOptions = computed(() => optionsOf(selected.value));
// En un combo, las personalizaciones de una parte a elegir solo salen si esta elegida.
const shownChoice = computed(() => activeModifiers(singleChoice.value, chosenOptions.value));
function choose(groupId: string, optionId: string) {
  const before = chosenOptions.value;
  const after = optionsOf({ ...selected.value, [groupId]: optionId });
  const synced = syncComboOptions(props.product?.modifiers, before, after);
  selected.value = Object.fromEntries(synced.map((o) => [o.groupId, o.id]));
}
const optionPrices = computed(() => {
  const product = props.product;
  if (!product) return [];
  return (product.modifiers ?? []).map((m) => ({ id: m.group.id, label: modifierLabel(m), options: groupPrices(product, m) }));
});
const missing = computed(() => missingModifiers(props.product?.modifiers, chosenOptions.value));
const unitPriceCents = computed(
  () => (target.value ? priceNow(target.value) : 0) + chosenOptions.value.reduce((sum, o) => sum + o.priceDeltaCents, 0)
);

// Cantidad en el pedido de este producto CON las opciones elegidas (0 si aun no se ha añadido).
// Al ser el mismo estado global que usa el carrito, tocar aqui el "+"/"-" se refleja
// tambien en /carrito sin recargar nada.
const lineKey = computed(() => (target.value ? cartLineKey(target.value.id, chosenOptions.value) : ""));
const quantity = computed(() => lines.value.find((l) => l.key === lineKey.value)?.quantity ?? 0);

function increase() {
  if (!target.value || missing.value.length) return;
  add(
    {
      id: target.value.id,
      name: target.value.name,
      priceCents: priceNow(target.value),
      imageUrl: props.url,
    },
    chosenOptions.value
  );
}

function decrease() {
  if (!target.value) return;
  setQuantity(lineKey.value, quantity.value - 1);
}

// Boton explicito debajo de la cantidad: para quien no relacione el "+" del stepper con
// "añadir al pedido". Hace lo mismo que ese "+", con una confirmacion breve en el propio
// boton en vez de cerrar la vista ampliada.
const justAdded = ref(false);
let justAddedTimeout: ReturnType<typeof setTimeout> | null = null;

function onAddClick() {
  increase();
  justAdded.value = true;
  if (justAddedTimeout) clearTimeout(justAddedTimeout);
  justAddedTimeout = setTimeout(() => (justAdded.value = false), 1200);
}

onBeforeUnmount(() => {
  if (justAddedTimeout) clearTimeout(justAddedTimeout);
});

// Precios de la ficha: en el formato de la carta (Configuracion > Carta).
const { menuPrice, abbreviated } = useMenuPriceFormat();

function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
.lightbox {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(23, 19, 15, 0.92);
  padding: 32px 20px;
  cursor: zoom-out;
  overflow-y: auto;
}
.lightbox-card {
  max-width: min(90vw, 480px);
  max-height: 100%;
  cursor: default;
  /* Contiene el desplazamiento de .lightbox-page durante la animacion de swipe. */
  overflow: hidden;
  border-radius: 8px;
}
.lightbox-page { position: relative; display: flex; flex-direction: column; }
/* Sello «IA» sobre la foto, arriba a la izquierda (como en la casilla de la carta) */
.ai-badge {
  position: absolute;
  top: 10px;
  left: 10px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 4px 8px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.04em;
  line-height: 1;
  pointer-events: none;
  backdrop-filter: blur(2px);
}
.lightbox-image {
  width: 100%;
  max-height: 60vh;
  border-radius: 8px 8px 0 0;
  object-fit: contain;
  background: #000;
}
.lightbox-image--fill { object-fit: cover; }
.lightbox-noimage {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: min(90vw, 480px); /* sin foto que la ensanche, la ficha tendria el ancho del texto */
  height: min(220px, 30vh);
  border-radius: 8px 8px 0 0;
  background: var(--surface-alt);
  color: var(--text-muted);
  font-size: 13px;
}
.lightbox-info {
  background: var(--surface);
  border-radius: 0 0 8px 8px;
  padding: 16px 18px calc(18px + env(safe-area-inset-bottom, 0px));
}
/* Sin foto: la tarjeta de info es todo el contenido, sin franja negra encima */
.lightbox-image + .lightbox-info { border-top: 1px solid var(--border); }

.lightbox-heading { display: flex; align-items: center; gap: 12px; }
.lightbox-name { flex: 1; }
.lightbox-fav {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--field-border);
  background: transparent;
  color: var(--text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.lightbox-fav.active { background: var(--danger); border-color: var(--danger); color: var(--bg); }
.lightbox-fav.active svg { fill: currentColor; }
.lightbox-fav:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.lightbox-name { margin: 0; }
.lightbox-price { color: var(--accent); font-size: 15px; font-weight: 600; white-space: nowrap; }
.lightbox-desc { color: var(--text-muted); font-size: 13.5px; line-height: 1.5; margin: 8px 0 0; }
.ai-photo-note {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--accent-soft);
}
.ai-photo-icon { flex-shrink: 0; margin-top: 1px; color: var(--accent-strong); }
.ai-photo-note p { margin: 0; font-size: 13px; line-height: 1.5; }
.ai-photo-note a { color: var(--accent-strong); font-weight: 600; }
.lightbox-allergens { color: var(--text-muted); font-size: 11.5px; margin: 6px 0 0; opacity: 0.8; }

.lightbox-qty-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--border);
}
.lightbox-qty-label { font-size: 13.5px; color: var(--text); font-weight: 600; }

.qty { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.qty-btn {
  width: 30px;
  height: 30px;
  border-radius: 4px;
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--text);
  font-size: 16px;
  line-height: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.qty-btn:hover { border-color: var(--accent); color: var(--accent); }
.qty-btn:disabled { opacity: 0.35; cursor: default; }
.qty-btn:disabled:hover { border-color: var(--border-strong); color: var(--text); }
.qty-value { min-width: 16px; text-align: center; font-variant-numeric: tabular-nums; }

.lightbox-add { width: 100%; margin-top: 12px; }

.coffee-facts {
  display: grid;
  grid-template-columns: auto 1fr;
  gap: 4px 12px;
  margin: 10px 0 0;
  font-size: 13px;
}
.coffee-facts dt { color: var(--text-muted); }
.coffee-facts dd { margin: 0; color: var(--text); }

.option-prices { margin-top: 14px; }
.option-prices ul { list-style: none; margin: 4px 0 0; padding: 0; }
.option-prices li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 6px 0;
  border-bottom: 1px solid var(--border);
  font-size: 13.5px;
}
.option-prices li:last-child { border-bottom: none; }
.option-prices .price { font-weight: 600; white-space: nowrap; }
.option-included { color: var(--text-muted); }

.lightbox-modifier { margin-top: 14px; display: flex; flex-direction: column; gap: 8px; }
.modifier-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.modifier-chips button {
  border: 1px solid var(--border-strong);
  border-radius: 999px;
  background: transparent;
  color: var(--text);
  padding: 7px 12px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.modifier-chips button.active { border-color: var(--accent); background: var(--accent); color: var(--bg); font-weight: 600; }
.chip-delta { font-size: 12px; opacity: 0.85; }

.lightbox-close {
  position: fixed;
  top: calc(20px + env(safe-area-inset-top, 0px));
  right: 20px;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--border-strong);
  background: var(--surface);
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.lightbox-close:hover { border-color: var(--accent); }

/* Solo escritorio (raton): en tactil ya se navega con el swipe, y las flechas fijas
   estorbarian sobre la imagen sin aportar nada. */
.lightbox-nav { display: none; }
@media (hover: hover) and (pointer: fine) {
  .lightbox-nav {
    position: fixed;
    top: 50%;
    transform: translateY(-50%);
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 1px solid var(--border-strong);
    background: var(--surface);
    color: var(--accent);
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    z-index: 1;
  }
  .lightbox-nav:hover { border-color: var(--accent); }
  .lightbox-nav-prev { left: 24px; }
  .lightbox-nav-next { right: 24px; }
}

.customer-photo-caption { margin: 6px 0 0; display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 10px; font-size: 13px; color: var(--text-muted); }
.customer-photo-caption .link-button { border: none; background: none; padding: 0; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
.customer-photos { margin-top: 14px; display: flex; flex-direction: column; gap: 8px; }
.customer-photo-strip { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 4px; }
.customer-photo-thumb { flex: 0 0 auto; width: 64px; height: 64px; padding: 0; border: 2px solid transparent; border-radius: 8px; overflow: hidden; background: var(--surface-alt); cursor: pointer; }
.customer-photo-thumb.active { border-color: var(--accent); }
.customer-photo-thumb { position: relative; }
.play-badge { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: #fff; background: rgba(0, 0, 0, 0.3); pointer-events: none; }
.customer-photo-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.lightbox-fade-enter-active, .lightbox-fade-leave-active { transition: opacity 0.15s ease; }
.lightbox-fade-enter-from, .lightbox-fade-leave-to { opacity: 0; }

/* Desplazamiento con la direccion del swipe (o de la flecha/tecla pulsada): la pagina
   saliente y la entrante se mueven en el mismo sentido, como si una empujara a la otra. */
.slide-next-enter-active, .slide-next-leave-active,
.slide-prev-enter-active, .slide-prev-leave-active {
  transition: transform 0.24s ease, opacity 0.24s ease;
}
.slide-next-enter-from { transform: translateX(90px); opacity: 0; }
.slide-next-leave-to { transform: translateX(-90px); opacity: 0; }
.slide-prev-enter-from { transform: translateX(-90px); opacity: 0; }
.slide-prev-leave-to { transform: translateX(90px); opacity: 0; }
</style>
