<template>
  <!-- Pantallas anchas apaisadas: productos a la izquierda; ticket a la derecha, fijo al hacer scroll -->
  <section class="order-taker wide-layout">
    <div class="wide-main">
    <!-- El texto a la izquierda; los botones, en columna a la derecha -->
    <!-- Modificando un pedido de la cola: se guarda sobre el mismo pedido, sin cobrarlo -->
    <div v-if="editing" class="card sent-notice edit-notice" role="status">
      <div class="sent-text">
        <p>Modificando el pedido <strong class="code">{{ editing.code }}</strong></p>
        <p class="muted edit-hint">Cambia lo que haga falta y pulsa «Guardar cambios». Se cobra después, desde la cola.</p>
      </div>
      <div class="sent-actions">
        <button class="button secondary" type="button" :disabled="submitting" @click="cancelEdit">Cancelar</button>
      </div>
    </div>
    <div v-else-if="lastCode" class="card sent-notice" role="status">
      <div class="sent-text">
        <p>
          Pedido <strong class="code">{{ lastCode }}</strong>
          {{
            lastPaidWith
              ? `guardado y cobrado (${PAYMENT_LABELS[lastPaidWith].toLowerCase()}).`
              : lastSplit
                ? "guardado: se cobra por partes (si queda algo, sigue en la cola)."
                : "enviado a la cola."
          }}
        </p>
        <p v-if="printNotice" class="print-notice" role="alert">{{ printNotice }}</p>
      </div>
      <div class="sent-actions">
        <button v-if="ticketPrintingEnabled && lastOrder && lastPaidWith" class="button" type="button" @click="printLastTicket">
          <Printer :size="16" :stroke-width="1.8" aria-hidden="true" />
          Imprimir ticket
        </button>
        <button class="button secondary" type="button" @click="lastCode = ''">Cerrar</button>
      </div>
    </div>

    <!-- Carta: mismos datos que la carta publica, en formato compacto para teclear rapido -->
    <!-- En movil el buscador va plegado: se abre con la lupa de la fila de categorias -->
    <input
      id="order-search"
      ref="searchInput"
      v-model="search"
      class="search"
      :class="{ 'search--open': searchOpen }"
      type="search" autocomplete="off"
      placeholder="Buscar producto"
      aria-label="Buscar producto"
    />
    <!-- Atajos a los mas pedidos: un toque suma una unidad, como en la cuadricula -->
    <div v-if="topItems.length && !search.trim()" class="shortcuts" aria-label="Más pedidos">
      <button
        v-for="item in topItems"
        :key="item.id"
        type="button"
        class="shortcut"
        :class="{ selected: quantityOf(item.id) }"
        :aria-label="`Añadir ${item.name}`"
        @click="markItem(item)"
      >
        <Layers v-if="item.isCombo" class="combo-icon" :size="14" :stroke-width="2" aria-label="Combo" />
        <span class="shortcut-name">{{ item.name }}</span>
        <span v-if="quantityOf(item.id)" class="shortcut-qty" aria-hidden="true">{{ quantityOf(item.id) }}</span>
      </button>
    </div>
    <div class="category-row">
    <button
      type="button"
      class="search-toggle"
      :class="{ active: searchOpen }"
      :aria-expanded="searchOpen"
      aria-controls="order-search"
      :aria-label="searchOpen ? 'Ocultar búsqueda' : 'Buscar producto'"
      :title="searchOpen ? 'Ocultar búsqueda' : 'Buscar producto'"
      @click="toggleSearch"
    >
      <Search :size="18" :stroke-width="2" aria-hidden="true" />
    </button>
    <nav v-if="!search.trim() && menu.length" ref="chipsNav" class="chips" aria-label="Categorías">
      <button
        v-for="category in menu"
        :key="category.id"
        type="button"
        class="chip"
        :class="{ active: activeCategoryId === category.id }"
        :data-cat-id="category.id"
        @click="chooseCategory(category.id)"
      >
        <Layers v-if="category.items.every((i) => i.isCombo)" class="combo-icon" :size="13" :stroke-width="2" aria-hidden="true" />
        {{ category.name }}
      </button>
    </nav>
    </div>

    <p v-if="loading && !menu.length" class="muted">Cargando la carta…</p>
    <p v-if="error" class="muted" style="color: var(--danger)">No se pudo cargar la carta.</p>
    <EmptyState v-if="menu.length && !visibleItems.length" :icon="SearchX" title="Ningún producto coincide con la búsqueda" />

    <!-- Cuadricula: un toque en la tarjeta suma una unidad; "−" resta. Deslizar a izquierda o
         derecha pasa a la categoria siguiente o anterior. -->
    <Transition :name="slideDirection === -1 ? 'grid-prev' : 'grid-next'" mode="out-in">
    <ul
      :key="search.trim() ? 'busqueda' : activeCategoryId ?? ''"
      class="product-grid"
      @touchstart.passive="onGridTouchStart"
      @touchend.passive="onGridTouchEnd"
    >
      <li v-for="item in visibleItems" :key="item.id" class="tile" :class="{ selected: quantityOf(item.id), combo: item.isCombo }">
        <button type="button" class="tile-add" :aria-label="`Añadir ${item.isCombo ? 'el combo ' : ''}${item.name}`" @click="markItem(item)">
          <span class="tile-head">
            <!-- Combos: destacados, con lo que llevan (lo que se elige se pide luego en el ticket) -->
            <span v-if="item.isCombo" class="tile-combo-badge">
              <Layers :size="13" :stroke-width="2.2" aria-hidden="true" />
              Combo
            </span>
            <span class="tile-name">{{ item.name }}</span>
            <span v-if="item.isCombo" class="tile-mods">{{ comboSummary(item.comboItems) }}</span>
            <!-- Que se le puede personalizar (p. ej. Adición · Base), para preguntarlo al tomar nota -->
            <span v-else-if="item.modifiers?.length" class="tile-mods">{{ modifierNames(item) }}</span>
          </span>
          <span class="tile-foot">
            <span v-if="item.offerPriceCents != null" class="tile-price on-offer" :title="item.offerName ?? undefined">
              <s>{{ formatPrice(item.priceCents) }}</s> {{ formatPrice(item.offerPriceCents) }}
            </span>
            <span v-else class="tile-price">{{ formatPrice(item.priceCents) }}</span>
            <!-- Aun con la foto generada con IA (o sin foto): se puede subir una real en «Mis fotos» -->
            <span
              v-if="!item.hasRealPhoto"
              class="tile-nophoto"
              role="img"
              aria-label="Sin foto real"
              title="Sin foto real: súbela en «Mis fotos de productos»"
            >
              <CameraOff :size="16" :stroke-width="2.2" aria-hidden="true" />
            </span>
          </span>
        </button>
        <template v-if="quantityOf(item.id)">
          <span class="tile-qty" aria-live="polite">{{ quantityOf(item.id) }}</span>
          <button type="button" class="tile-minus" :aria-label="`Quitar un ${item.name}`" @click="removeOne(item.id)">−</button>
        </template>
      </li>
    </ul>
    </Transition>
    <!-- Celular: al marcar un producto con personalizaciones, se eligen en un panel desde abajo -->
    <ProductOptionsSheet ref="optionsSheet" @add="addWithOptions" />

    <!-- Ticket -->
    </div>

    <aside class="wide-aside wide-aside--sticky">
    <section ref="ticketEl" class="card ticket">
      <!-- En cuanto se identifica al cliente, arriba del ticket: se ve de un vistazo para quien es -->
      <div v-if="customer" class="ticket-customer">
        <UserAvatar :avatar="customer.avatar" :name="customer.name" :size="56" />
        <strong>{{ customer.name }}</strong>
        <!-- Que no se olvide ofrecerle el producto gratis: hasta que se aplique el canje. -->
        <div v-if="customer.rewardAvailable && !redeeming" class="reward-alert" role="status">
          <Stamp :size="18" :stroke-width="1.8" aria-hidden="true" />
          <span>Tiene un <strong>canje de sellos</strong> disponible: {{ rewardLabel }} gratis. Con la tarjeta llena, este pedido no le suma sellos si no lo canjea.</span>
          <button v-if="lines.length" type="button" class="link-button" @click="openRedeem">Aplicar canje</button>
        </div>
      </div>
      <h3>{{ editing ? `Ticket · ${editing.code}` : "Ticket" }}</h3>
      <EmptyState v-if="!lines.length" :icon="Receipt" title="El ticket está vacío">Añade productos de la carta.</EmptyState>
      <ul v-else class="ticket-lines">
        <li v-for="line in lines" :key="line.key" class="ticket-line">
          <div class="ticket-line-main">
            <div class="qty">
              <button type="button" class="qty-btn" :aria-label="`Quitar un ${line.name}`" @click="setQuantity(line.key, line.quantity - 1)">−</button>
              <span class="qty-value">{{ line.quantity }}</span>
              <button type="button" class="qty-btn" :aria-label="`Añadir un ${line.name}`" @click="setQuantity(line.key, line.quantity + 1)">+</button>
            </div>
            <span class="ticket-line-name">{{ line.name }}</span>
            <span class="muted">{{ formatPrice(line.priceCents * line.quantity) }}</span>
          </div>
          <LineOptionsPicker
            :modifiers="itemsById.get(line.menuItemId)?.modifiers ?? []"
            :options="line.options"
            @change="setOptions(line.key, $event)"
          />
        </li>
        <li v-if="packagingCents" class="ticket-packaging muted"><span>Empaque (para llevar)</span><span>{{ formatPrice(packagingCents) }}</span></li>
        <li v-if="redeeming" class="ticket-discount">
          <button type="button" class="link-button" title="Cambiar o quitar el canje" @click="openRedeem">
            Canje de sellos · {{ redeemLine?.name ?? "elige el producto" }}
          </button>
          <span>− {{ formatPrice(redemptionCents) }}</span>
        </li>
        <li v-if="discount" class="ticket-discount">
          <button type="button" class="link-button" title="Cambiar o quitar el descuento" @click="openDiscount">
            Descuento · {{ discountLabel(discount) }}
          </button>
          <span>− {{ formatPrice(discountCents) }}</span>
        </li>
        <li class="ticket-total"><span>Total</span><span>{{ formatPrice(finalCents) }}</span></li>
      </ul>
      <!-- «Va bien con» lo que lleva el ticket, solo para llevar: el cliente sigue en la barra y se le
           puede ofrecer. En mesa, cuando se mira el ticket ya ha terminado de pedir (en el celular
           se sugiere al marcar cada producto, en la barra superior). -->
      <PairingSuggestions v-if="lines.length && isTakeaway" class="ticket-pairings" :menu="menu" :lines="lines" @add="addItem" />
      <p v-if="discountIssue" class="muted" style="color: var(--danger)">{{ discountIssue }}</p>
      <button v-if="lines.length && !discount" type="button" class="link-button add-discount" @click="openDiscount">
        <Percent :size="15" :stroke-width="1.8" aria-hidden="true" />
        Aplicar descuento
      </button>
      <DiscountDialog ref="discountDialog" :gross-cents="grossCents" :redeem-cents="redemptionCents" @apply="onDiscount" />
      <RedeemDialog ref="redeemDialog" :gross-cents="grossCents" :lines="lines" :customer="customer" :discount="discount" @apply="onRedemption" />

      <!-- Compacto, para que el ticket quepa sin scroll en la tablet: las mesas solo con su numero en
           una fila; debajo barra, para llevar y, en mesa o barra, la casilla "para llevar". -->
      <div class="field">
        <span class="muted">¿Dónde? (mesas 1–6)</span>
        <div class="places" role="radiogroup" aria-label="Mesa, barra o para llevar">
          <button
            v-for="p in PLACES"
            :key="p.id"
            type="button"
            role="radio"
            :aria-checked="place === p.id"
            :aria-label="p.label"
            :class="{ active: place === p.id, wide: p.id === 'LLEVAR' || p.id === BAR }"
            :disabled="servedAtTable && p.id === 'LLEVAR'"
            :title="servedAtTable && p.id === 'LLEVAR' ? 'Ya está servido en mesa: si se lo llevan, marca «para llevar» en su mesa' : undefined"
            @click="place = p.id"
          >
            {{ p.id === "LLEVAR" || p.id === BAR ? p.label : p.id }}
          </button>
          <!-- En mesa o barra, pero piden algo para llevar: se empaqueta y lleva el recargo -->
          <label v-if="place && place !== 'LLEVAR'" class="takeaway-check" title="Se lo llevan: va empaquetado y lleva el recargo por empaque">
            <input v-model="takeaway" type="checkbox" role="switch" />
            <span>Empaquetar</span>
          </label>
        </div>
      </div>

      <!-- Cliente y nota son opcionales: plegados tras un enlace hasta que se usan -->
      <div v-if="customer" class="field">
        <span class="muted">Cliente</span>
        <div class="customer-chip">
          <span><strong>{{ customer.name }}</strong> · <span class="code">{{ customer.customerCode }}</span></span>
          <button class="button secondary" type="button" @click="setCustomer(null)">Quitar</button>
        </div>
      </div>
      <div v-else-if="showCustomer" class="field">
        <span class="muted">Cliente (para sumar sus sellos)</span>
        <CustomerLookup @found="setCustomer($event)" />
      </div>
      <label v-if="showNote || note" class="field">
        <span class="muted">Nota</span>
        <input ref="noteInput" v-model="note" type="text" maxlength="200" placeholder="Ej. sin azúcar, bien caliente" />
      </label>
      <div v-if="!customer && !showCustomer || !(showNote || note)" class="optional-links">
        <button v-if="!customer && !showCustomer" type="button" class="link-button" @click="showCustomer = true">+ Cliente (sellos)</button>
        <button v-if="!(showNote || note)" type="button" class="link-button" @click="openNote">+ Nota</button>
      </div>

      <p v-if="missingChoice" class="muted" style="color: var(--danger)">Elige la opción marcada en rojo: la de siempre está agotada, el producto no tiene una o es lo que se elige en un combo.</p>
      <p v-if="submitError" class="muted" style="color: var(--danger)">{{ submitError }}</p>
      <!-- Pagar (guardar y cobrar en el acto, sin pasar por la cola): en la cabecera de la seccion, a
           la derecha del titulo. Primero "Pagar"; al pulsarlo, en su lugar, las formas de pago.
           Solo en cliente: Teleport fuera de #teleports no se renderiza en SSR. -->
      <ClientOnly v-if="!editing">
        <Teleport to="#staff-hero-actions">
          <!-- Entre "Pagar" y las formas de pago, deslizando: hacia la izquierda al avanzar y hacia
               la derecha al volver -->
          <div class="hero-pay">
            <Transition :name="choosingPayment ? 'pay-forward' : 'pay-back'" mode="out-in">
              <div v-if="choosingPayment" key="methods" class="hero-pay-step">
                <span class="muted hero-pay-label">Cobrar {{ formatPrice(finalCents) }} con:</span>
                <button
                  v-for="method in PAYMENT_OPTIONS"
                  :key="method"
                  class="button"
                  type="button"
                  :disabled="!canSubmit"
                  @click="askWho(() => (method === 'EFECTIVO' ? cashDialog?.open() : submit(method)))"
                >
                  {{ submitting ? "Guardando…" : PAYMENT_LABELS[method] }}
                </button>
                <!-- Mesa y barra: se guarda servido y se abre «Dividir cuenta» (cada uno paga lo suyo) -->
                <button
                  v-if="place && place !== 'LLEVAR'"
                  class="button secondary"
                  type="button"
                  :disabled="!canSubmit"
                  @click="askWho(() => submit(null, null, true))"
                >
                  <Split :size="16" :stroke-width="1.8" aria-hidden="true" />
                  Dividir
                </button>
                <button class="button secondary" type="button" :disabled="submitting" @click="choosingPayment = false">Volver</button>
              </div>
              <button v-else key="pay" class="button" type="button" :disabled="!canSubmit" @click="choosingPayment = true">
                <Banknote :size="16" :stroke-width="1.8" aria-hidden="true" />
                Pagar
              </button>
            </Transition>
          </div>
        </Teleport>
      </ClientOnly>
      <CashChangeDialog ref="cashDialog" :total-cents="finalCents" :busy="submitting" @confirm="payCash" />
      <StaffActingPicker v-if="pendingAction" @chosen="onWhoChosen" @cancel="pendingAction = null" />
      <div v-if="editing" class="ticket-actions">
        <button class="button" type="button" :disabled="!canSubmit" @click="askWho(() => saveEdit())">
          {{ submitting ? "Guardando…" : "Guardar cambios" }}
        </button>
        <button class="button secondary" type="button" :disabled="submitting" @click="cancelEdit">Cancelar</button>
      </div>
      <div v-else-if="queueEnabled || lines.length" class="ticket-actions">
        <!-- Sin cola nadie lo prepararia: solo se registran pedidos ya servidos y cobrados -->
        <button v-if="queueEnabled" class="button secondary" type="button" :disabled="!canSubmit" @click="askWho(() => submit())">
          {{ submitting ? "Haciendo pedido…" : "Hacer pedido" }}
        </button>
        <button v-if="lines.length" class="button secondary" type="button" :disabled="submitting" @click="reset">Vaciar</button>
      </div>
    </section>
    </aside>

    <!-- Resumen fijo: con la lista larga, el ticket queda lejos (en el diseño ancho no hace falta) -->
    <div v-if="cartCount" class="sticky-bar">
      <span>{{ cartCount }} {{ cartCount === 1 ? "producto" : "productos" }} · {{ formatPrice(finalCents) }}</span>
      <button class="button" type="button" @click="ticketEl?.scrollIntoView({ behavior: 'smooth', block: 'start' })">Ver ticket</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Banknote, CameraOff, Layers, Percent, Printer, Receipt, Search, SearchX, Split, Stamp } from "lucide-vue-next";
import { useTicketPrinter } from "~/composables/useTicketPrinter";
import EmptyState from "~/components/EmptyState.vue";
import { gql } from "graphql-tag";
import PairingSuggestions from "~/components/PairingSuggestions.vue";
import { cartLineKey, orderLinesInput, useCart, type CartLine, type CartLineOption } from "~/composables/useCart";
import { MENU_QUERY, comboSummary, defaultCartOptions, itemPairings, missingModifiers, priceNow, useMenuPrices, type MenuCategory, type MenuItem } from "~/composables/useMenu";
import { PHONE_QUERY, useTopbarPairings } from "~/composables/useTopbarPairings";
import CashChangeDialog from "~/components/CashChangeDialog.vue";
import StaffActingPicker from "~/components/StaffActingPicker.vue";
import DiscountDialog from "~/components/DiscountDialog.vue";
import RedeemDialog from "~/components/RedeemDialog.vue";
import { useStaffAuth } from "~/composables/useAuth";
import LineOptionsPicker from "~/components/LineOptionsPicker.vue";
import ProductOptionsSheet from "~/components/ProductOptionsSheet.vue";
import UserAvatar from "~/components/UserAvatar.vue";
import { useOrderQueueEnabled, usePackagingFee, useRewardLabel } from "~/composables/useSiteSettings";
import {
  ORDER_FIELDS,
  PAYMENT_LABELS,
  PAYMENT_OPTIONS,
  discountAmount,
  discountInputOf,
  discountLabel,
  discountProblem,
  redemptionAmount,
  redemptionProblem,
  useEditingOrder,
  type CustomerMatch,
  type DiscountInput,
  type RedemptionInput,
  type PaymentMethod,
} from "~/composables/useStaffOrders";
import { BAR_TABLE, TABLES } from "~/composables/useTables";
import { fuzzyFilter } from "~/composables/useFuzzySearch";
import { goToSection } from "~/composables/useStaffSections";

const TOP_MENU_ITEMS = gql`
  query TopMenuItems($limit: Int) {
    topMenuItems(limit: $limit)
  }
`;
// Se piden algunos de mas: los borrados o no disponibles no estan en la carta y se descartan.
const SHORTCUT_COUNT = 5;

const UPDATE_STAFF_ORDER = gql`
  mutation UpdateStaffOrder($id: ID!, $input: StaffOrderUpdateInput!) {
    updateStaffOrder(id: $id, input: $input) {
      ${ORDER_FIELDS}
    }
  }
`;

const CREATE_STAFF_ORDER = gql`
  mutation CreateStaffOrder($input: StaffOrderInput!) {
    createStaffOrder(input: $input) {
      ${ORDER_FIELDS}
    }
  }
`;

const { result, loading, error, refetch: refetchMenu } = useQuery<{ menu: MenuCategory[]; menuPricesChangeAt: string | null }>(MENU_QUERY);
// Sin las categorias vacias (p. ej. "Combos" mientras no haya ninguno disponible).
const menu = computed(() => (result.value?.menu ?? []).filter((c) => c.items.length));

// Modificar un pedido de la cola (lo fija su boton de modificar): se carga en un ticket aparte, para
// no perder el pedido nuevo que se estuviera tomando. Se fija al abrir; al salir se suelta.
const editingOrder = useEditingOrder();
const editing = editingOrder.value;
onBeforeUnmount(() => {
  editingOrder.value = null;
});

// Ticket propio: no se mezcla con el carrito publico aunque sea el mismo navegador.
const { lines, add, setQuantity, setOptions, clear, cartCount, totalCents } = useCart(
  editing ? "staff-edit-lines" : "staff-ticket-lines"
);
// Ofertas por franja: precios al dia en las tarjetas y en el ticket. Al modificar un pedido, el
// ticket no se toca: sus lineas conservan el precio con que se pidieron.
useMenuPrices(result, refetchMenu, lines, () => !!editing);

const search = ref("");
const searchOpen = ref(false);
const searchInput = ref<HTMLInputElement | null>(null);

// Al cerrar el buscador se borra lo escrito: si no, la carta seguiria filtrada sin que se vea por que.
async function toggleSearch() {
  searchOpen.value = !searchOpen.value;
  if (searchOpen.value) {
    await nextTick();
    searchInput.value?.focus();
  } else {
    search.value = "";
  }
}
// Calculada (no asignada al cargar): asi el servidor ya pinta la primera categoria marcada y la
// hidratacion no deja la clase "active" desincronizada.
const chosenCategoryId = ref<string | null>(null);
const activeCategoryId = computed(() =>
  menu.value.some((c) => c.id === chosenCategoryId.value) ? chosenCategoryId.value : menu.value[0]?.id ?? null
);

// Swipe horizontal sobre los productos: categoria siguiente (hacia la izquierda) o anterior. Se
// mide al empezar y al acabar el toque, sin seguir el dedo, como en la ficha de la carta
// (ImageLightbox.vue): asi no interfiere con el scroll vertical. Con busqueda no hay categorias.
const SWIPE_THRESHOLD = 45;
let swipeStartX = 0;
let swipeStartY = 0;
function onGridTouchStart(event: TouchEvent) {
  swipeStartX = event.touches[0].clientX;
  swipeStartY = event.touches[0].clientY;
}
function onGridTouchEnd(event: TouchEvent) {
  if (search.value.trim() || menu.value.length < 2) return;
  const deltaX = event.changedTouches[0].clientX - swipeStartX;
  const deltaY = event.changedTouches[0].clientY - swipeStartY;
  if (Math.abs(deltaX) < SWIPE_THRESHOLD || Math.abs(deltaX) < Math.abs(deltaY)) return;
  const index = menu.value.findIndex((c) => c.id === activeCategoryId.value);
  const next = menu.value[index + (deltaX < 0 ? 1 : -1)];
  if (next) chooseCategory(next.id);
}

// Hacia donde se mueve la cuadricula al cambiar de categoria: a una posterior (swipe a la
// izquierda o chip a la derecha), los productos salen por la izquierda y entran por la derecha.
const slideDirection = ref<1 | -1>(1);
function chooseCategory(id: string) {
  const from = menu.value.findIndex((c) => c.id === activeCategoryId.value);
  const to = menu.value.findIndex((c) => c.id === id);
  if (to === from) return;
  slideDirection.value = to > from ? 1 : -1;
  chosenCategoryId.value = id;
}

// La categoria elegida (con un toque o con un swipe), visible en la fila de categorias.
const chipsNav = ref<HTMLElement | null>(null);
watch(activeCategoryId, async (id) => {
  await nextTick();
  chipsNav.value
    ?.querySelector<HTMLElement>(`[data-cat-id="${id}"]`)
    ?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "nearest" });
});

// Con busqueda, en toda la carta y de mas a menos parecido (sin tildes, palabras en cualquier orden
// y con alguna errata: ver useFuzzySearch); sin ella, la categoria elegida.
const visibleItems = computed<MenuItem[]>(() => {
  if (search.value.trim()) return fuzzyFilter(menu.value.flatMap((c) => c.items), search.value, (i) => i.name, Infinity);
  return menu.value.find((c) => c.id === activeCategoryId.value)?.items ?? [];
});

const itemsById = computed(() => new Map(menu.value.flatMap((c) => c.items).map((i) => [i.id, i])));

const { result: topResult } = useQuery<{ topMenuItems: string[] }>(TOP_MENU_ITEMS, { limit: SHORTCUT_COUNT + 5 });
const topItems = computed(() =>
  (topResult.value?.topMenuItems ?? [])
    .map((id) => itemsById.value.get(id))
    .filter((i): i is MenuItem => !!i)
    .slice(0, SHORTCUT_COUNT)
);

function modifierNames(item: MenuItem) {
  return (item.modifiers ?? []).filter((m) => !m.comboPartName).map((m) => m.group.name).join(" · ");
}

function quantityOf(menuItemId: string) {
  return lines.value.filter((l) => l.menuItemId === menuItemId).reduce((sum, l) => sum + l.quantity, 0);
}
function addItem(item: MenuItem) {
  add({ id: item.id, name: item.name, priceCents: priceNow(item) }, defaultCartOptions(item));
}

// Celular: al marcar un producto, sus «Va bien con» en la barra superior (el ticket queda lejos).
const topbarPairings = useTopbarPairings();
const isPhone = ref(false);
let phoneQuery: MediaQueryList | null = null;
const onPhoneChange = () => {
  isPhone.value = !!phoneQuery?.matches;
  if (!isPhone.value) topbarPairings.hide();
};
onMounted(() => {
  phoneQuery = window.matchMedia(PHONE_QUERY);
  onPhoneChange();
  phoneQuery.addEventListener("change", onPhoneChange);
});
onBeforeUnmount(() => {
  phoneQuery?.removeEventListener("change", onPhoneChange);
  topbarPairings.hide();
});

/** Producto marcado en la carta (cuadricula o atajos): se añade y, en el celular, se sugiere lo que va con el. */
function markItem(item: MenuItem) {
  // En el celular, con personalizaciones: primero se eligen (el ticket queda lejos para cambiarlas).
  if (isPhone.value && optionsSheet.value?.hasChoices(item)) {
    optionsSheet.value.open(item);
    return;
  }
  addItem(item);
  if (isPhone.value) topbarPairings.show(item.name, itemPairings(menu.value, item.id));
}
const optionsSheet = ref<InstanceType<typeof ProductOptionsSheet> | null>(null);
function addWithOptions(item: MenuItem, options: CartLineOption[]) {
  add({ id: item.id, name: item.name, priceCents: priceNow(item) }, options);
  topbarPairings.show(item.name, itemPairings(menu.value, item.id));
}
// Lo que se toca en la barra va a este ticket (sin abrir otra tanda de sugerencias).
watch(topbarPairings.picked, (item) => {
  if (!item) return;
  topbarPairings.picked.value = null;
  addItem(item);
});
// El "−" de la tarjeta quita primero de la linea sin personalizar; si no la hay, de la ultima.
function removeOne(menuItemId: string) {
  const itemLines = lines.value.filter((l) => l.menuItemId === menuItemId);
  const line = itemLines.find((l) => l.options.every((o) => o.isDefault)) ?? itemLines[itemLines.length - 1];
  if (line) setQuantity(line.key, line.quantity - 1);
}

// Lineas con una personalizacion obligatoria sin elegir (su opcion por defecto esta agotada o no la hay).
const missingChoice = computed(() =>
  lines.value.some((l) => missingModifiers(itemsById.value.get(l.menuItemId)?.modifiers, l.options).length)
);

// Las mesas y la barra (que se guarda como servicio en mesa con table = "Barra"), o para llevar.
const BAR = BAR_TABLE;
const PLACES = [...TABLES, { id: "LLEVAR", label: "Para llevar" }];
// Servido en mesa sin cobrar: no puede pasar a para llevar (se quedaria sin poder cobrarse); si se
// lo llevan, se marca "para llevar" dentro de la mesa.
const servedAtTable = !!editing && editing.status === "ENTREGADO" && editing.serviceType === "MESA";
// Sin valor por defecto: obliga a elegir, para que ningun pedido acabe en la mesa equivocada.
const place = ref("");
// Lo que mostrara el pedido al crearlo (lo calcula la API): solo en "Para llevar".
const packagingFee = usePackagingFee();
const rewardLabel = useRewardLabel();
const queueEnabled = useOrderQueueEnabled();
const takeaway = ref(false);
const isTakeaway = computed(() => place.value === "LLEVAR" || (!!place.value && takeaway.value));
const packagingCents = computed(() => (isTakeaway.value ? packagingFee.value : 0));
const customer = ref<CustomerMatch | null>(null);
const note = ref("");
// Plegados hasta que se pulsa su enlace (o ya tienen algo): ver el ticket en la plantilla.
const showCustomer = ref(false);
const showNote = ref(false);
const noteInput = ref<HTMLInputElement | null>(null);
async function openNote() {
  showNote.value = true;
  await nextTick();
  noteInput.value?.focus();
}

// Canje de sellos y descuento del ticket. El canje sigue al producto (su linea, por key) aunque
// cambie el orden del ticket; si se quita ese producto, no deja enviar hasta que se elija otro.
// El descuento va sobre lo que queda tras el canje y se recalcula si cambian los productos (un 10 %
// sigue siendo un 10 %); si deja de valer (p. ej. un importe fijo mayor), tampoco deja enviar.
const { staff } = useStaffAuth();
const redeeming = ref(false);
const redeemLineKey = ref<string | null>(null);
// Codigo de canje temporal que dio el cliente (comprobado en el dialogo); la API lo vuelve a mirar al guardar.
const redeemCode = ref<string | null>(null);
const discount = ref<DiscountInput | null>(null);
const discountDialog = ref<InstanceType<typeof DiscountDialog> | null>(null);
const redeemDialog = ref<InstanceType<typeof RedeemDialog> | null>(null);
const grossCents = computed(() => totalCents.value + packagingCents.value);
const redemption = computed<RedemptionInput | null>(() => {
  if (!redeeming.value) return null;
  const lineIndex = lines.value.findIndex((l) => l.key === redeemLineKey.value);
  return { lineIndex: lineIndex === -1 ? null : lineIndex, code: redeemCode.value };
});
const redeemLine = computed(() => lines.value.find((l) => l.key === redeemLineKey.value) ?? null);
const redemptionCents = computed(() => (redemption.value ? redemptionAmount(redemption.value, lines.value) : 0));
const baseCents = computed(() => Math.max(grossCents.value - redemptionCents.value, 0));
const discountCents = computed(() => (discount.value ? discountAmount(discount.value, baseCents.value) : 0));
const finalCents = computed(() => Math.max(baseCents.value - discountCents.value, 0));
const discountIssue = computed(() => {
  if (!lines.value.length) return null;
  if (redemption.value) {
    if (!customer.value) return "Para canjear sellos, identifica al cliente";
    if (!redeemLine.value) return "El producto del canje ya no está en el ticket: elige otro";
    const problem = redemptionProblem(redemption.value, lines.value);
    if (problem) return problem;
  }
  if (!discount.value) return null;
  // El descuento que ya tenia el pedido y no se toco: lo comprobo quien lo puso (p. ej. gestion,
  // por encima del tope de barra) y la API lo recalcula sobre el nuevo importe.
  if (editing && JSON.stringify(discount.value) === originalDiscount) return null;
  return discountProblem(discount.value, baseCents.value, staff.value?.role);
});
function openDiscount() {
  discountDialog.value?.open(discount.value);
}
function openRedeem() {
  redeemDialog.value?.open(redemption.value);
}
function onDiscount(value: DiscountInput | null) {
  discount.value = value;
  discountDialog.value?.close();
}
function onRedemption(value: RedemptionInput | null) {
  redeeming.value = !!value;
  redeemLineKey.value = value ? lines.value[value.lineIndex ?? -1]?.key ?? null : null;
  // Al cambiar solo el producto del canje no se vuelve a pedir el codigo: se conserva.
  redeemCode.value = value ? value.code ?? redeemCode.value : null;
  redeemDialog.value?.close();
}
// El canje es de un cliente: si se quita o se cambia por otro, se quita (el nuevo tendria que dar su codigo).
function setCustomer(next: CustomerMatch | null) {
  if (next?.id !== customer.value?.id) {
    redeeming.value = false;
    redeemLineKey.value = null;
    redeemCode.value = null;
  }
  customer.value = next;
}
const ticketEl = ref<HTMLElement | null>(null);

const submitting = ref(false);
const submitError = ref("");
const lastCode = ref("");
const lastPaidWith = ref<PaymentMethod | null>(null);
// El ultimo se guardo para cobrarlo por partes: quien usa este componente abre «Dividir cuenta».
const lastSplit = ref(false);
const emit = defineEmits<{ split: [order: any] }>();
// El ultimo pedido guardado, para imprimir su ticket desde el aviso (sin pasar por la cola).
const lastOrder = ref<any>(null);
const { enabled: ticketPrintingEnabled, printTicket } = useTicketPrinter();
const printNotice = ref("");
async function printLastTicket() {
  if (lastOrder.value) printNotice.value = (await printTicket(lastOrder.value)) ?? "";
}
const choosingPayment = ref(false);

const canSubmit = computed(
  () => !submitting.value && lines.value.length > 0 && !!place.value && !missingChoice.value && !discountIssue.value
);

function reset() {
  clear();
  place.value = "";
  takeaway.value = false;
  customer.value = null;
  note.value = "";
  showCustomer.value = false;
  showNote.value = false;
  discount.value = null;
  redeeming.value = false;
  redeemLineKey.value = null;
  redeemCode.value = null;
  search.value = "";
  choosingPayment.value = false;
}

// Cuenta compartida: antes de guardar cada pedido se pregunta quien lo toma, para que quede a su
// nombre aunque la tablet la vayan usando varias personas. Con cuenta propia, directamente.
const pendingAction = ref<(() => void) | null>(null);
function askWho(action: () => void) {
  if (staff.value?.shared) pendingAction.value = action;
  else action();
}
function onWhoChosen() {
  const action = pendingAction.value;
  pendingAction.value = null;
  action?.();
}

// Efectivo: antes, el modal calcula el cambio; al confirmar se guarda y se cierra (si falla, el error sale en el ticket).
const cashDialog = ref<InstanceType<typeof CashChangeDialog> | null>(null);
async function payCash(cashReceivedCents: number) {
  await submit("EFECTIVO", cashReceivedCents);
  cashDialog.value?.close();
}

// Con metodo de pago: guardar y pagar (nace entregado y cobrado).
// cashReceivedCents: en efectivo, lo que entrego el cliente (si se anoto en el modal).
// splitPayment: guardar servido (mesa o barra) y cobrarlo por partes.
async function submit(paymentMethod: PaymentMethod | null = null, cashReceivedCents: number | null = null, splitPayment = false) {
  if (!canSubmit.value) return;
  submitting.value = true;
  submitError.value = "";
  try {
    const { mutate } = useMutation(CREATE_STAFF_ORDER);
    const res = await mutate({
      input: {
        items: orderLinesInput(lines.value),
        serviceType: place.value === "LLEVAR" ? "LLEVAR" : "MESA",
        table: place.value === "LLEVAR" ? null : place.value,
        takeaway: isTakeaway.value,
        customerId: customer.value?.id ?? null,
        note: note.value.trim() || null,
        paymentMethod,
        cashReceivedCents,
        splitPayment: splitPayment || null,
        redemption: redemption.value,
        discount: discount.value,
      },
    });
    lastCode.value = res?.data?.createStaffOrder.code ?? "";
    lastOrder.value = res?.data?.createStaffOrder ?? null;
    printNotice.value = "";
    lastPaidWith.value = paymentMethod;
    lastSplit.value = splitPayment;
    reset();
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (splitPayment && lastOrder.value) emit("split", lastOrder.value);
  } catch (err: any) {
    submitError.value = err?.message ?? "No se pudo enviar el pedido";
  } finally {
    submitting.value = false;
  }
}

// --- Modificar un pedido: se carga en el ticket tal cual esta y se guarda sobre el mismo ---
let originalDiscount = "null";
function loadForEdit(order: any) {
  const loaded: CartLine[] = [];
  for (const item of order.items) {
    const options = (item.options ?? []).map((o: any) => ({
      id: o.optionId,
      groupId: o.groupId,
      name: o.name,
      priceDeltaCents: o.priceDeltaCents,
      isDefault: o.isDefault,
    }));
    const key = cartLineKey(item.menuItemId, options);
    const twin = loaded.find((l) => l.key === key);
    if (twin) {
      twin.quantity += item.quantity;
      continue;
    }
    const deltas = options.reduce((sum: number, o: { priceDeltaCents: number }) => sum + o.priceDeltaCents, 0);
    // Con el precio del pedido (la API conserva el de las lineas que no cambian).
    loaded.push({ key, menuItemId: item.menuItemId, name: item.name, basePriceCents: item.priceCents - deltas, priceCents: item.priceCents, quantity: item.quantity, imageUrl: null, options });
  }
  lines.value = loaded;
  place.value = order.serviceType === "LLEVAR" ? "LLEVAR" : order.table ?? "";
  takeaway.value = order.serviceType === "MESA" && !!order.takeaway;
  customer.value = order.customer
    ? { id: order.customer.id, name: order.customer.name, customerCode: order.customer.customerCode, avatar: order.customer.avatar, rewardAvailable: order.customer.rewardAvailable }
    : null;
  note.value = order.note ?? "";
  redeeming.value = !!order.redemption;
  redeemLineKey.value = order.redemption ? loaded[order.redemption.lineIndex ?? -1]?.key ?? null : null;
  discount.value = discountInputOf(order.discount);
  originalDiscount = JSON.stringify(discount.value);
}
if (editing) loadForEdit(editing);

function cancelEdit() {
  editingOrder.value = null;
  clear();
  goToSection("cola");
}

async function saveEdit() {
  if (!editing || !canSubmit.value) return;
  submitting.value = true;
  submitError.value = "";
  try {
    const { mutate } = useMutation(UPDATE_STAFF_ORDER);
    await mutate({
      id: editing.id,
      input: {
        items: orderLinesInput(lines.value),
        serviceType: place.value === "LLEVAR" ? "LLEVAR" : "MESA",
        table: place.value === "LLEVAR" ? null : place.value,
        takeaway: isTakeaway.value,
        customerId: customer.value?.id ?? null,
        note: note.value.trim() || null,
        redemption: redemption.value,
        discount: discount.value,
      },
    });
    cancelEdit();
  } catch (err: any) {
    submitError.value = err?.message ?? "No se pudo guardar el pedido";
  } finally {
    submitting.value = false;
  }
}

function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
.order-taker { max-width: 720px; padding-bottom: 72px; }
/* overflow-x: clip, sin crear zona de scroll: la cuadricula que entra o sale de lado (cambio de
   categoria) no saca una barra horizontal momentanea. */
.order-taker .wide-main { gap: 0; overflow-x: clip; }
@media (min-width: 1000px) and (orientation: landscape) {
  .order-taker { max-width: none; padding-bottom: 0; }
}
input {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}
.code { font-family: ui-monospace, monospace; font-weight: 700; letter-spacing: 0.06em; color: var(--accent); }

.sent-notice { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; border-color: var(--accent); }
.sent-text { min-width: 0; }
.sent-text p { margin: 0; }
.edit-notice .edit-hint { margin-top: 4px; font-size: 14px; }
.print-notice { margin-top: 6px !important; color: var(--danger); font-size: 14px; }
/* Botones uno debajo de otro, del mismo ancho, pegados al borde derecho */
.sent-actions { display: flex; flex-direction: column; align-items: stretch; gap: 8px; flex-shrink: 0; }

.search { display: none; margin-bottom: 10px; }
.shortcuts { display: flex; gap: 6px; overflow-x: auto; padding: 6px 6px 8px 0; margin-bottom: 4px; }
.shortcut {
  position: relative;
  flex-shrink: 0;
  max-width: 160px;
  min-height: 40px;
  padding: 8px 14px;
  border: 1px solid var(--accent);
  border-radius: 8px;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: transform 0.08s ease;
}
.shortcut:active { transform: scale(0.97); }
.shortcut.selected { background: var(--accent); color: var(--bg); }
.shortcut-name { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.shortcut-qty {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--bg);
  color: var(--accent);
  border: 1px solid var(--accent);
  font-size: 11.5px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
}
.search.search--open { display: block; }
.category-row { display: flex; align-items: flex-start; gap: 6px; margin-bottom: 6px; }
.search-toggle {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 50%;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}
.search-toggle.active { border-color: var(--accent); color: var(--accent); }
.search-toggle:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.chips { display: flex; gap: 6px; overflow-x: auto; padding-bottom: 6px; min-width: 0; }
/* Pantalla ancha: buscador siempre visible, sin lupa */
@media (min-width: 1000px) and (orientation: landscape) {
  .search { display: block; }
  .search-toggle { display: none; }
}
.chip {
  flex-shrink: 0;
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  border-radius: 999px;
  padding: 6px 12px;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.chip.active { border-color: var(--accent); color: var(--accent); font-weight: 600; }

/* Cambio de categoria: la cuadricula saliente y la entrante se mueven en el sentido del gesto,
   como en la ficha de la carta (ImageLightbox.vue), pero mas rapido: se cambia a menudo. */
.grid-next-enter-active, .grid-next-leave-active,
.grid-prev-enter-active, .grid-prev-leave-active { transition: transform 0.16s ease, opacity 0.16s ease; }
.grid-next-enter-from, .grid-prev-leave-to { transform: translateX(60px); opacity: 0; }
.grid-next-leave-to, .grid-prev-enter-from { transform: translateX(-60px); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .grid-next-enter-active, .grid-next-leave-active,
  .grid-prev-enter-active, .grid-prev-leave-active { transition: none; }
}
.product-grid {
  list-style: none;
  padding: 0;
  margin: 0 0 20px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
}
.tile { position: relative; min-width: 0; }
.tile-add {
  width: 100%;
  height: 100%;
  min-height: 76px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  padding: 10px 10px 8px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: border-color 0.12s ease, transform 0.08s ease;
}
.tile-add:active { transform: scale(0.97); }
.tile.selected .tile-add { border: 2px solid var(--accent); padding: 9px 9px 7px; }
.tile-name {
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.25;
  overflow-wrap: anywhere;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.tile-head { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.tile-mods { font-size: 12px; line-height: 1.25; color: var(--accent); overflow-wrap: anywhere; }
/* Con unidades, el "−" ocupa la esquina inferior derecha: que no tape las personalizaciones */
.tile.selected .tile-mods { padding-right: 30px; }
.tile-price { font-size: 12.5px; color: var(--text-muted); }
.tile-price.on-offer { color: var(--accent); font-weight: 700; }
.tile-price.on-offer s { color: var(--text-muted); font-weight: 400; }
.tile.combo .tile-add { background: var(--accent-soft); border-color: var(--accent); }
.tile-combo-badge {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 8px 1px 6px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font-size: 11.5px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}
.combo-icon { flex-shrink: 0; vertical-align: -2px; color: var(--accent); }
.shortcut .combo-icon { margin-right: 4px; color: inherit; }
.chip.active .combo-icon { color: inherit; }
.tile-foot { display: flex; align-items: center; gap: 6px; }
.tile-nophoto { display: inline-flex; color: var(--danger); }
.tile-qty {
  position: absolute;
  top: -6px;
  right: -6px;
  min-width: 24px;
  height: 24px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--bg);
  font-size: 13px;
  font-weight: 700;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.tile-minus {
  position: absolute;
  right: 4px;
  bottom: 4px;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--accent);
  background: var(--bg);
  color: var(--accent);
  font-size: 18px;
  line-height: 1;
  cursor: pointer;
}

.ticket { display: flex; flex-direction: column; gap: 14px; scroll-margin-top: 80px; }
.ticket h3 { text-transform: uppercase; margin: 0; }
.ticket-lines { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
/* Por si algo de una linea no cabe en un movil (letra del sistema grande): que no ensanche la pagina */
.ticket { min-width: 0; overflow-x: clip; }
.ticket-lines li { display: flex; justify-content: space-between; gap: 12px; }
.ticket-lines li.ticket-line { flex-direction: column; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--border); }
.ticket-line-main { display: flex; align-items: center; gap: 10px; }
.ticket-line-name { flex: 1; min-width: 0; font-weight: 600; }
.qty { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
.qty-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  border: 1px solid var(--accent);
  background: transparent;
  color: var(--accent);
  font-size: 17px;
  line-height: 1;
  cursor: pointer;
}
.qty-value { min-width: 18px; text-align: center; font-variant-numeric: tabular-nums; }

.ticket-lines li.ticket-discount { align-items: baseline; color: var(--accent); }
.link-button { border: none; background: none; padding: 2px 0; color: var(--accent); font: inherit; font-size: 14px; text-decoration: underline; text-align: left; cursor: pointer; }
.add-discount { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; }
.ticket-pairings { margin-top: 10px; }
.ticket-total { border-top: 1px solid var(--border); padding-top: 6px; font-weight: 700; }
.field { display: flex; flex-direction: column; gap: 6px; }
/* Dos filas: las 6 mesas (solo el numero) y debajo barra, para llevar y la casilla "para llevar" */
.places { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 6px; container-type: inline-size; }
.places button {
  grid-column: span 1;
  min-height: 42px;
  border: 1px solid var(--accent);
  border-radius: 8px;
  background: transparent;
  color: var(--accent);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.places button.wide { grid-column: span 2; }
.places button.active { background: var(--accent); color: var(--bg); }
.places button:disabled { opacity: 0.35; cursor: not-allowed; }
.ticket-customer { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; padding-bottom: 12px; border-bottom: 1px solid var(--border); }
.ticket-customer strong { font-size: 17px; overflow-wrap: anywhere; }
.reward-alert {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 6px 8px;
  width: 100%;
  margin-top: 4px;
  padding: 10px 12px;
  border: 1px solid var(--accent);
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
  font-size: 14px;
}
.reward-alert strong { font-size: inherit; }
.reward-alert svg { flex-shrink: 0; color: var(--accent); }
.takeaway-check { grid-column: span 2; display: inline-flex; align-items: center; justify-content: center; gap: 6px; font-size: 14px; font-weight: 600; cursor: pointer; }
.optional-links { display: flex; gap: 16px; flex-wrap: wrap; }
.takeaway-check input { margin: 0; }
/* Ticket estrecho (celular): el interruptor encima del texto, que en fila se monta sobre «Para llevar» */
@container (max-width: 400px) { .takeaway-check { flex-direction: column; gap: 2px; font-size: 12px; line-height: 1.1; } }
.customer-chip { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.ticket-actions { display: flex; gap: 8px; flex-wrap: wrap; }
/* Cabecera de la seccion (#staff-hero-actions): "Pagar" o, tras pulsarlo, las formas de pago.
   Al cambiar, se deslizan como las categorias (.grid-next/.grid-prev), pero menos: es un hueco pequeño. */
.hero-pay { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.hero-pay-step { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px; }
.pay-forward-enter-active, .pay-forward-leave-active, .pay-back-enter-active, .pay-back-leave-active {
  transition: transform 0.18s ease, opacity 0.18s ease;
}
.pay-forward-leave-to, .pay-back-enter-from { transform: translateX(-24px); opacity: 0; }
.pay-forward-enter-from, .pay-back-leave-to { transform: translateX(24px); opacity: 0; }
@media (prefers-reduced-motion: reduce) {
  .pay-forward-enter-active, .pay-forward-leave-active, .pay-back-enter-active, .pay-back-leave-active { transition: none; }
}
.hero-pay .button { min-height: 44px; }
.hero-pay-label { font-size: 14px; }

.sticky-bar {
  position: fixed;
  left: var(--sidebar-w, 0px);
  right: 0;
  /* Encima de la barra inferior del personal */
  bottom: var(--quickbar-height, 0px);
  transform: translateY(var(--viewport-bottom-gap, 0px)); /* plugins/viewport-bottom.client.ts */
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  background: var(--bg);
  border-top: 1px solid var(--border-strong);
  z-index: 10;
}
/* Diseño ancho: el ticket ya esta siempre a la vista (columna fija), sobra la barra "Ver ticket" */
@media (min-width: 1000px) and (orientation: landscape) { .sticky-bar { display: none; } }
/* Movil: dos columnas, tarjetas mas anchas para leer el nombre entero y acertar con el dedo */
@media (max-width: 600px) {
  .product-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .tile-add { min-height: 84px; padding: 12px 12px 10px; }
  .tile.selected .tile-add { padding: 11px 11px 9px; }
  .tile-name { font-size: 15px; }
  .tile-mods { font-size: 13px; }
  .tile-price { font-size: 13.5px; }
}
/* Diseño ancho: tarjetas de producto mas grandes, en tres columnas */
@media (min-width: 1000px) and (orientation: landscape) {
  .product-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
  .tile-add { min-height: 104px; padding: 14px 14px 12px; gap: 10px; }
  .tile.selected .tile-add { padding: 13px 13px 11px; }
  .tile-name { font-size: 17px; }
  .tile-mods { font-size: 14px; }
  .tile-price { font-size: 15px; }
  .tile-qty { min-width: 28px; height: 28px; font-size: 15px; }
}
</style>
