<template>
  <section class="pricing">
    <SegmentedControl
      v-model="view"
      aria-label="Vista"
      :options="[
        { value: 'subida', label: 'Subida', icon: TrendingUp },
        { value: 'ofertas', label: 'Ofertas', icon: BadgePercent },
        { value: 'tarifas', label: 'Tarifas', icon: Layers },
        { value: 'historial', label: 'Historial', icon: History },
        { value: 'analisis', label: 'Análisis', icon: ChartScatter },
      ]"
    />

    <p v-if="loadError" class="error">{{ loadError }}</p>

    <!-- ===================== Subida ===================== -->
    <div v-if="view === 'subida'" class="stack">
      <div v-if="revertFrom" class="card revert-head">
        <p class="summary">
          <strong>Volver a los precios de «{{ revertFrom.name }}».</strong>
          <span class="muted">Los productos y suplementos que no estaban en esa tarifa mantienen su precio. Puedes retocar cualquier precio.</span>
        </p>
        <button class="button secondary small" type="button" @click="closeRevert">Subida por %</button>
      </div>
      <p v-if="revertFrom && previewError" class="error">{{ previewError }}</p>
      <form v-if="!revertFrom" class="card controls" @submit.prevent="loadPreview">
        <div class="categories" role="group" aria-label="Categorías que suben">
          <label v-for="cat in categories" :key="cat.id" class="chip" :class="{ active: increase.categoryIds.includes(cat.id) }">
            <input v-model="increase.categoryIds" type="checkbox" class="visually-hidden" :value="cat.id" />
            <Check v-if="increase.categoryIds.includes(cat.id)" :size="15" :stroke-width="2.4" aria-hidden="true" />
            {{ cat.name }}
          </label>
        </div>
        <div class="control-row">
          <label class="field percent">
            <span class="muted">Subida</span>
            <span class="suffix-input">
              <input v-model.number="increase.percent" type="number" step="0.5" min="-50" max="100" required />
              <span class="muted">%</span>
            </span>
          </label>
          <label class="field">
            <span class="muted">Redondeo hacia arriba</span>
            <select v-model.number="increase.roundTo">
              <option :value="1">Sin redondeo</option>
              <option :value="100">A 100</option>
              <option :value="500">A 500</option>
              <option :value="1000">A 1.000</option>
            </select>
          </label>
          <label class="check">
            <input v-model="increase.includeOptions" type="checkbox" role="switch" />
            Subir suplementos
          </label>
          <button class="button" type="submit" :disabled="previewBusy || !increase.categoryIds.length">
            {{ preview ? "Recalcular" : "Ver propuesta" }}
          </button>
        </div>
        <p v-if="previewError" class="error">{{ previewError }}</p>
      </form>

      <template v-if="preview">
        <div class="table card" role="table" aria-label="Precios propuestos">
          <div class="tr th" role="row">
            <span role="columnheader">Producto</span>
            <span role="columnheader" class="num">Ahora</span>
            <span role="columnheader" class="num">Nuevo</span>
            <span role="columnheader" class="num">Cambio</span>
          </div>
          <div v-for="row in preview.items" :key="row.menuItemId" class="tr" :class="{ same: row.newCents === row.currentCents }" role="row">
            <span role="cell" class="product">
              <strong>{{ row.name }}</strong>
              <span class="muted sub">{{ row.categoryName }}</span>
            </span>
            <span role="cell" class="num tabular-nums"><span class="cell-label">Ahora</span>{{ formatPrice(row.currentCents) }}<span v-if="row.currentCents" class="eur">{{ formatEur(row.currentCents) }}</span></span>
            <span role="cell" class="num">
              <span class="cell-label">Nuevo</span>
              <input v-model.number="row.newCents" class="price-input tabular-nums" type="number" min="0" step="1" :aria-label="`Precio nuevo de ${row.name}`" />
              <span v-if="validCents(row.newCents) && row.newCents" class="eur">{{ formatEur(row.newCents) }}</span>
            </span>
            <span role="cell" class="num tabular-nums"><span class="cell-label">Cambio</span><span :class="diffClass(row)">{{ diffLabel(row) }}</span></span>
          </div>
          <template v-if="preview.options.length">
            <div class="tr subhead" role="row"><span role="columnheader">Suplementos</span></div>
            <div v-for="row in preview.options" :key="row.optionId" class="tr" :class="{ same: row.newCents === row.currentCents }" role="row">
              <span role="cell" class="product"><strong>{{ row.name }}</strong></span>
              <span role="cell" class="num tabular-nums"><span class="cell-label">Ahora</span>+{{ formatPrice(row.currentCents) }}<span v-if="row.currentCents" class="eur">{{ formatEur(row.currentCents, "+") }}</span></span>
              <span role="cell" class="num">
                <span class="cell-label">Nuevo</span>
                <input v-model.number="row.newCents" class="price-input tabular-nums" type="number" min="0" step="1" :aria-label="`Suplemento nuevo de ${row.name}`" />
                <span v-if="validCents(row.newCents) && row.newCents" class="eur">{{ formatEur(row.newCents, "+") }}</span>
              </span>
              <span role="cell" class="num tabular-nums"><span class="cell-label">Cambio</span><span :class="diffClass(row)">{{ diffLabel(row) }}</span></span>
            </div>
          </template>
        </div>

        <form class="card save" @submit.prevent="saveList()">
          <label class="field">
            <span class="muted">Nombre de la tarifa</span>
            <input v-model="listForm.name" maxlength="60" required />
          </label>
          <label class="field">
            <span class="muted">Entra en vigor</span>
            <input v-model="listForm.effectiveAt" type="datetime-local" required />
          </label>
          <div class="save-actions">
            <p class="muted summary">
              {{ changedCount }} {{ changedCount === 1 ? "precio cambia" : "precios cambian" }}.
              <template v-if="startsNow">Se aplica en cuanto la guardes.</template>
              <template v-else>Se aplica sola en esa fecha; hasta entonces puedes cancelarla en «Tarifas».</template>
              <template v-if="draft">
                <br />{{ draftNote || sentence(`Borrador guardado el ${formatDate(draft.updatedAt)}${draft.updatedByName ? ` por ${draft.updatedByName}` : ""}`) }}
                <button class="link-button" type="button" :disabled="draftBusy" @click="discardDraft">Descartar borrador</button>
              </template>
            </p>
            <div v-if="confirmingNow" class="save-buttons confirm">
              <span class="muted">¿Aplicar ya? La carta cambia en este momento.</span>
              <button class="button" type="button" :disabled="saveBusy" @click="saveList(true)">Sí, aplicar</button>
              <button class="button secondary" type="button" @click="confirmingNow = false">No</button>
            </div>
            <div v-else class="save-buttons">
              <button class="button secondary" type="button" :disabled="draftBusy || saveBusy" @click="saveDraft">
                Guardar borrador
              </button>
              <button
                v-if="!startsNow"
                class="button secondary"
                type="button"
                :disabled="saveBusy || !changedCount"
                @click="confirmingNow = true"
              >
                Aplicar ahora
              </button>
              <button class="button" type="submit" :disabled="saveBusy || !changedCount">
                {{ startsNow ? "Aplicar ya" : "Programar subida" }}
              </button>
            </div>
          </div>
          <p v-if="saveError" class="error">{{ saveError }}</p>
        </form>
      </template>
      <p v-if="savedMessage" class="notice"><Check :size="16" :stroke-width="2" aria-hidden="true" />{{ savedMessage }}</p>
    </div>

    <!-- ===================== Ofertas ===================== -->
    <div v-else-if="view === 'ofertas'" class="stack">
      <div class="offers-head">
        <p class="muted summary">Rebajan el precio de unos productos unos días a unas horas, en la carta y en «Tomar pedido». Si coinciden varias, vale la más barata; los suplementos no cambian.</p>
        <button v-if="!offerForm" class="button" type="button" @click="startOffer()">+ Oferta</button>
      </div>

      <form v-if="offerForm" class="card offer-form" @submit.prevent="saveOffer">
        <div class="offer-grid">
          <label class="field">
            <span class="muted">Nombre (lo ve el cliente)</span>
            <input v-model="offerForm.name" maxlength="60" required placeholder="De 8 a 11, precios de 2026" />
          </label>
          <label class="field">
            <span class="muted">Tipo</span>
            <select v-model="offerForm.kind">
              <option value="TARIFA">Tarifa anterior</option>
              <option value="PORCENTAJE">% de descuento</option>
              <option value="PRECIO_FIJO">Precio fijo</option>
            </select>
          </label>
          <label v-if="offerForm.kind === 'TARIFA'" class="field">
            <span class="muted">Tarifa</span>
            <select v-model="offerForm.priceListId" required>
              <option v-for="l in appliedLists" :key="l.id" :value="l.id">{{ l.name }}{{ l.current ? " (vigente)" : "" }}</option>
            </select>
          </label>
          <label v-else-if="offerForm.kind === 'PORCENTAJE'" class="field">
            <span class="muted">Descuento</span>
            <span class="suffix-input">
              <input v-model.number="offerForm.percent" type="number" min="1" max="99" step="1" required />
              <span class="muted">%</span>
            </span>
          </label>
          <label v-else class="field">
            <span class="muted">Precio (COP)</span>
            <input v-model.number="offerForm.fixedCents" type="number" min="0" step="1" required />
          </label>
          <label class="field">
            <span class="muted">Productos</span>
            <select v-model="offerForm.scope">
              <option value="TODO">Toda la carta</option>
              <option value="CATEGORIAS">Unas categorías</option>
              <option value="PRODUCTOS">Unos productos</option>
            </select>
          </label>
        </div>

        <div v-if="offerForm.scope === 'CATEGORIAS'" class="categories" role="group" aria-label="Categorías de la oferta">
          <label v-for="cat in categories" :key="cat.id" class="chip" :class="{ active: offerForm.categoryIds.includes(cat.id) }">
            <input v-model="offerForm.categoryIds" type="checkbox" class="visually-hidden" :value="cat.id" />
            <Check v-if="offerForm.categoryIds.includes(cat.id)" :size="15" :stroke-width="2.4" aria-hidden="true" />
            {{ cat.name }}
          </label>
        </div>
        <div v-else-if="offerForm.scope === 'PRODUCTOS'" class="product-pick">
          <input v-model="productFilter" type="search" placeholder="Buscar producto…" aria-label="Buscar producto" />
          <div class="categories product-chips" role="group" aria-label="Productos de la oferta">
            <label v-for="item in filteredProducts" :key="item.id" class="chip" :class="{ active: offerForm.menuItemIds.includes(item.id) }">
              <input v-model="offerForm.menuItemIds" type="checkbox" class="visually-hidden" :value="item.id" />
              <Check v-if="offerForm.menuItemIds.includes(item.id)" :size="15" :stroke-width="2.4" aria-hidden="true" />
              {{ item.name }}
            </label>
          </div>
        </div>

        <div class="control-row">
          <div class="field">
            <span class="muted">Días</span>
            <div class="categories" role="group" aria-label="Días de la oferta">
              <label v-for="(d, i) in WEEKDAY_LABELS" :key="d" class="chip day" :class="{ active: offerForm.weekdays.includes(i + 1) }" :title="WEEKDAY_NAMES[i]">
                <input v-model="offerForm.weekdays" type="checkbox" class="visually-hidden" :value="i + 1" />
                {{ d }}
              </label>
            </div>
          </div>
          <label class="field">
            <span class="muted">De</span>
            <input v-model="offerForm.from" type="time" required />
          </label>
          <label class="field">
            <span class="muted">A</span>
            <input v-model="offerForm.to" type="time" required />
          </label>
          <label class="field">
            <span class="muted">Desde el día (opcional)</span>
            <input v-model="offerForm.startDate" type="date" />
          </label>
          <label class="field">
            <span class="muted">Hasta el día (opcional)</span>
            <input v-model="offerForm.endDate" type="date" />
          </label>
        </div>

        <div class="save-actions">
          <label class="check">
            <input v-model="offerForm.active" type="checkbox" role="switch" />
            Activa
          </label>
          <span class="actions">
            <button class="button secondary" type="button" @click="offerForm = null">Cancelar</button>
            <button class="button" type="submit" :disabled="saveBusy">Guardar oferta</button>
          </span>
        </div>
        <p v-if="offerError" class="error">{{ offerError }}</p>
      </form>

      <EmptyState v-if="!offers.length && !offerForm" :icon="BadgePercent" title="Sin ofertas">
        Por ejemplo: «De 8 a 11, precios de 2026», o un 20 % en las bebidas frías por la tarde.
      </EmptyState>
      <div v-for="o in offers" :key="o.id" class="card offer-card" :class="{ paused: !o.active }">
        <div class="offer-info">
          <strong>{{ o.name }}</strong>
          <span class="muted sub">{{ offerSummary(o) }}</span>
        </div>
        <span class="badge" :class="o.runningNow ? 'current' : o.active ? 'scheduled' : ''">
          {{ o.runningNow ? "En marcha" : o.active ? "Activa" : "Pausada" }}
        </span>
        <span class="actions">
          <button class="icon-button small" type="button" :aria-label="`Editar ${o.name}`" title="Editar" @click="startOffer(o)">
            <Pencil :size="16" :stroke-width="1.8" aria-hidden="true" />
          </button>
          <template v-if="deletingOffer === o.id">
            <button class="button secondary small danger" type="button" :disabled="saveBusy" @click="removeOffer(o.id)">Sí, borrar</button>
            <button class="button secondary small" type="button" @click="deletingOffer = null">No</button>
          </template>
          <button v-else class="icon-button small" type="button" :aria-label="`Borrar ${o.name}`" title="Borrar" @click="deletingOffer = o.id">
            <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
          </button>
        </span>
      </div>
    </div>

    <!-- ===================== Tarifas ===================== -->
    <div v-else-if="view === 'tarifas'" class="stack">
      <EmptyState v-if="!listsLoading && !priceLists.length" :icon="Layers" title="Aún no hay tarifas">
        La primera se guarda sola con los precios actuales.
      </EmptyState>
      <div v-for="list in priceLists" :key="list.id" class="card list-card">
        <button class="list-head" type="button" :aria-expanded="openList === list.id" @click="openList = openList === list.id ? null : list.id">
          <ChevronRight class="chev" :class="{ open: openList === list.id }" :size="16" :stroke-width="2" aria-hidden="true" />
          <span class="list-title">
            <strong>{{ list.name }}</strong>
            <span class="muted sub">
              {{ list.status === "PROGRAMADA" ? "Entra en vigor el" : list.status === "APLICADA" ? "Desde el" : "Era para el" }}
              {{ formatDate(list.effectiveAt) }}<template v-if="list.createdByName"> · {{ list.createdByName }}</template>
              · {{ list.items.length }} {{ list.items.length === 1 ? "producto" : "productos" }}
            </span>
          </span>
          <span class="badge" :class="badgeClass(list)">{{ badgeLabel(list) }}</span>
        </button>
        <ExpandTransition>
          <div v-if="openList === list.id" class="list-body">
            <ul class="entries">
              <li v-for="i in list.items" :key="i.menuItemId">
                <span>{{ i.name }}</span>
                <span class="tabular-nums">
                  <template v-if="list.status !== 'APLICADA' && i.previousCents != null"><span class="muted">{{ formatPrice(i.previousCents) }} → </span></template>{{ formatPrice(i.priceCents) }}
                  <span v-if="i.priceCents" class="eur">{{ formatEur(i.priceCents) }}</span>
                </span>
              </li>
              <li v-for="o in list.options" :key="o.optionId">
                <span>{{ o.name }}</span>
                <span class="tabular-nums">
                  <template v-if="list.status !== 'APLICADA' && o.previousCents != null"><span class="muted">+{{ formatPrice(o.previousCents) }} → </span></template>+{{ formatPrice(o.priceDeltaCents) }}
                  <span v-if="o.priceDeltaCents" class="eur">{{ formatEur(o.priceDeltaCents, "+") }}</span>
                </span>
              </li>
            </ul>
            <div v-if="list.status === 'APLICADA' && !list.current" class="actions">
              <button class="button secondary small" type="button" :disabled="previewBusy" @click="startRevert(list)">
                <Undo2 :size="15" :stroke-width="2" aria-hidden="true" />Volver a estos precios
              </button>
            </div>
            <div v-if="list.status === 'PROGRAMADA'" class="actions">
              <template v-if="cancelling === list.id">
                <span class="muted">¿Cancelar la subida «{{ list.name }}»?</span>
                <button class="button secondary small danger" type="button" :disabled="saveBusy" @click="cancelList(list.id)">Sí, cancelar</button>
                <button class="button secondary small" type="button" @click="cancelling = null">No</button>
              </template>
              <button v-else class="button secondary small" type="button" @click="cancelling = list.id">Cancelar subida</button>
            </div>
          </div>
        </ExpandTransition>
      </div>
    </div>

    <!-- ===================== Analisis (ingenieria de carta) ===================== -->
    <div v-else-if="view === 'analisis'" class="analysis">
      <PriceSimulationReport />
      <MenuEngineeringReport />
    </div>

    <!-- ===================== Historial ===================== -->
    <div v-else class="stack">
      <label class="field history-pick">
        <span class="muted">Producto</span>
        <select v-model="historyItemId">
          <option value="">Todos los cambios recientes</option>
          <optgroup v-for="cat in categories" :key="cat.id" :label="cat.name">
            <option v-for="item in cat.items" :key="item.id" :value="item.id">{{ item.name }}</option>
          </optgroup>
        </select>
      </label>
      <EmptyState v-if="!historyLoading && !history.length" :icon="History" title="Sin cambios de precio">
        {{ historyItemId ? "Este producto no ha cambiado de precio desde que se guarda el historial." : "Aún no se ha cambiado ningún precio." }}
      </EmptyState>
      <div v-else class="table card history" :class="{ single: historyItemId }" role="table" aria-label="Cambios de precio">
        <div class="tr th" role="row">
          <span role="columnheader">Fecha</span>
          <span v-if="!historyItemId" role="columnheader">Producto</span>
          <span role="columnheader" class="num">Precio</span>
          <span role="columnheader">Origen</span>
        </div>
        <div v-for="c in history" :key="c.id" class="tr" role="row">
          <span role="cell" class="tabular-nums">{{ formatDate(c.at) }}</span>
          <span v-if="!historyItemId" role="cell"><strong>{{ c.name }}</strong></span>
          <span role="cell" class="num tabular-nums">
            <template v-if="c.fromCents == null">{{ formatPrice(c.toCents) }} <span class="muted">(nuevo)</span></template>
            <template v-else>
              <span class="muted">{{ formatPrice(c.fromCents) }} →</span> {{ formatPrice(c.toCents) }}
              <span :class="c.toCents > c.fromCents ? 'up' : 'down'">{{ pct(c.fromCents, c.toCents) }}</span>
            </template>
          </span>
          <span role="cell" class="muted">
            {{ c.source === "tarifa" ? `Tarifa «${c.priceListName ?? "?"}»` : "Carta" }}<template v-if="c.staffName"> · {{ c.staffName }}</template>
          </span>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import ExpandTransition from "~/components/ExpandTransition.vue";
import { gql } from "graphql-tag";
import { BadgePercent, ChartScatter, Check, ChevronRight, History, Layers, Pencil, Trash2, TrendingUp, Undo2 } from "lucide-vue-next";
import MenuEngineeringReport from "~/components/MenuEngineeringReport.vue";
import PriceSimulationReport from "~/components/PriceSimulationReport.vue";
import EmptyState from "~/components/EmptyState.vue";
import SegmentedControl from "~/components/SegmentedControl.vue";
import { useCopPerEur } from "~/composables/useSiteSettings";

interface PreviewRow {
  name: string;
  currentCents: number;
  newCents: number;
}
interface PreviewItem extends PreviewRow {
  menuItemId: string;
  categoryName: string | null;
}
interface PreviewOption extends PreviewRow {
  groupId: string;
  optionId: string;
}
interface PriceListView {
  id: string;
  name: string;
  status: "PROGRAMADA" | "APLICADA" | "CANCELADA";
  effectiveAt: string;
  appliedAt: string | null;
  createdByName: string | null;
  current: boolean;
  items: { menuItemId: string; name: string; priceCents: number; previousCents: number | null }[];
  options: { optionId: string; name: string; priceDeltaCents: number; previousCents: number | null }[];
}
interface PriceChangeView {
  id: string;
  name: string;
  fromCents: number | null;
  toCents: number;
  at: string;
  staffName: string | null;
  source: "carta" | "tarifa";
  priceListName: string | null;
}

const MENU_QUERY = gql`
  query PricingMenu {
    menu { id name items(includeUnavailable: true) { id name } }
  }
`;
const LISTS_QUERY = gql`
  query PriceLists {
    priceLists {
      id name status effectiveAt appliedAt createdByName current
      items { menuItemId name priceCents previousCents }
      options { optionId name priceDeltaCents previousCents }
    }
  }
`;
const HISTORY_QUERY = gql`
  query PriceHistory($menuItemId: ID) {
    priceHistory(menuItemId: $menuItemId) { id name fromCents toCents at staffName source priceListName }
  }
`;
const PREVIEW_QUERY = gql`
  query PricePreview($input: PriceIncreaseInput!) {
    pricePreview(input: $input) {
      items { menuItemId name categoryName currentCents newCents }
      options { groupId optionId name currentCents newCents }
    }
  }
`;
const REVERT_QUERY = gql`
  query PriceRevertPreview($priceListId: ID!) {
    priceRevertPreview(priceListId: $priceListId) {
      items { menuItemId name categoryName currentCents newCents }
      options { groupId optionId name currentCents newCents }
    }
  }
`;
const SAVE_MUTATION = gql`
  mutation SavePriceList($input: PriceListInput!) { savePriceList(input: $input) { id status } }
`;
const DRAFT_FIELDS = "categoryIds percent roundTo includeOptions name effectiveAt revertPriceListId revertPriceListName items { id currentCents newCents } options { id currentCents newCents } updatedAt updatedByName";
const DRAFT_QUERY = gql`query PriceDraft { priceDraft { ${DRAFT_FIELDS} } }`;
const SAVE_DRAFT_MUTATION = gql`mutation SavePriceDraft($input: PriceDraftInput!) { savePriceDraft(input: $input) { ${DRAFT_FIELDS} } }`;
const DELETE_DRAFT_MUTATION = gql`mutation DeletePriceDraft { deletePriceDraft }`;
const CANCEL_MUTATION = gql`
  mutation CancelPriceList($id: ID!) { cancelPriceList(id: $id) { id status } }
`;

interface OfferView {
  id: string;
  name: string;
  active: boolean;
  kind: "TARIFA" | "PORCENTAJE" | "PRECIO_FIJO";
  priceListId: string | null;
  priceListName: string | null;
  percent: number | null;
  fixedCents: number | null;
  scope: "TODO" | "CATEGORIAS" | "PRODUCTOS";
  categoryIds: string[];
  menuItemIds: string[];
  weekdays: number[];
  from: string;
  to: string;
  startDate: string | null;
  endDate: string | null;
  runningNow: boolean;
}

const OFFER_FIELDS = "id name active kind priceListId priceListName percent fixedCents scope categoryIds menuItemIds weekdays from to startDate endDate runningNow";
const OFFERS_QUERY = gql`query Offers { offers { ${OFFER_FIELDS} } }`;
const SAVE_OFFER_MUTATION = gql`mutation SaveOffer($id: ID, $input: OfferInput!) { saveOffer(id: $id, input: $input) { id } }`;
const DELETE_OFFER_MUTATION = gql`mutation DeleteOffer($id: ID!) { deleteOffer(id: $id) }`;
const WEEKDAY_LABELS = ["L", "M", "X", "J", "V", "S", "D"];
const WEEKDAY_NAMES = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

type View = "subida" | "ofertas" | "tarifas" | "historial" | "analisis";
const route = useRoute();
// /staff?s=precios&producto=<id> (enlace "Historial" de la carta) abre el historial de ese producto.
const linkedItem = typeof route.query.producto === "string" ? route.query.producto : "";
const view = ref<View>(linkedItem ? "historial" : "subida");
const historyItemId = ref(linkedItem);

const { result: menuResult, error: menuError } = useQuery<{ menu: { id: string; name: string; items: { id: string; name: string }[] }[] }>(
  MENU_QUERY,
  null,
  { fetchPolicy: "cache-and-network" }
);
const { result: listsResult, loading: listsLoading, refetch: refetchLists } = useQuery<{ priceLists: PriceListView[] }>(
  LISTS_QUERY,
  null,
  { fetchPolicy: "cache-and-network" }
);
const { result: historyResult, loading: historyLoading, refetch: refetchHistory } = useQuery<{ priceHistory: PriceChangeView[] }>(
  HISTORY_QUERY,
  () => ({ menuItemId: historyItemId.value || null }),
  () => ({ fetchPolicy: "cache-and-network", enabled: view.value === "historial" })
);

const categories = computed(() => (menuResult.value?.menu ?? []).filter((c) => c.items.length));
const priceLists = computed(() => listsResult.value?.priceLists ?? []);
const history = computed(() => historyResult.value?.priceHistory ?? []);
const loadError = computed(() => (menuError.value ? "No se pudo cargar la carta." : ""));

// --- Subida ---
const increase = reactive({ categoryIds: [] as string[], percent: 8, roundTo: 500, includeOptions: true });
// Al cargar la carta, todas las categorias marcadas: lo normal es subir toda la carta.
watch(
  categories,
  (cats) => {
    if (!increase.categoryIds.length && cats.length) increase.categoryIds = cats.map((c) => c.id);
  },
  { immediate: true }
);

const preview = ref<{ items: PreviewItem[]; options: PreviewOption[] } | null>(null);
const previewBusy = ref(false);
const previewError = ref("");
function previewInput() {
  const all = increase.categoryIds.length === categories.value.length;
  return {
    categoryIds: all ? null : increase.categoryIds,
    percent: Number(increase.percent) || 0,
    roundTo: increase.roundTo,
    includeOptions: increase.includeOptions,
  };
}
type PreviewData = { items: PreviewItem[]; options: PreviewOption[] };
// Copia editable: los precios nuevos se retocan a mano en la tabla.
const editable = (data: PreviewData | null | undefined) =>
  data ? { items: data.items.map((i) => ({ ...i })), options: data.options.map((o) => ({ ...o })) } : null;

// Vuelta a los precios de una tarifa anterior (en vez de una subida por %).
const revertFrom = ref<{ id: string; name: string } | null>(null);
async function loadRevertPreview(priceListId: string) {
  previewBusy.value = true;
  previewError.value = "";
  savedMessage.value = "";
  try {
    const { data: res } = await useNuxtApp().$apollo.defaultClient.query<{ priceRevertPreview: PreviewData }>({
      query: REVERT_QUERY,
      variables: { priceListId },
      fetchPolicy: "no-cache",
    });
    preview.value = editable(res?.priceRevertPreview);
  } catch (err: any) {
    preview.value = null;
    previewError.value = err?.message ?? "No se pudieron cargar los precios de esa tarifa";
  } finally {
    previewBusy.value = false;
  }
}
function localNow() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
async function startRevert(list: PriceListView) {
  revertFrom.value = { id: list.id, name: list.name };
  listForm.name = `Vuelta a ${list.name}`.slice(0, 60);
  listForm.effectiveAt = localNow();
  draftNote.value = "";
  view.value = "subida";
  window.scrollTo({ top: 0 });
  await loadRevertPreview(list.id);
}
function closeRevert() {
  revertFrom.value = null;
  preview.value = null;
  previewError.value = "";
  listForm.name = `Precios ${nextYear}`;
  listForm.effectiveAt = `${nextYear}-01-01T00:00`;
}

async function loadPreview() {
  revertFrom.value = null;
  previewBusy.value = true;
  previewError.value = "";
  savedMessage.value = "";
  try {
    const { data: res } = await useNuxtApp().$apollo.defaultClient.query<{ pricePreview: { items: PreviewItem[]; options: PreviewOption[] } }>({
      query: PREVIEW_QUERY,
      variables: { input: previewInput() },
      fetchPolicy: "no-cache",
    });
    preview.value = editable(res?.pricePreview);
  } catch (err: any) {
    previewError.value = err?.message ?? "No se pudo calcular la subida";
  } finally {
    previewBusy.value = false;
  }
}

const nextYear = new Date().getFullYear() + 1;
const listForm = reactive({ name: `Precios ${nextYear}`, effectiveAt: `${nextYear}-01-01T00:00` });
const startsNow = computed(() => !!listForm.effectiveAt && new Date(listForm.effectiveAt).getTime() <= Date.now());
const changedRows = computed(() => ({
  items: (preview.value?.items ?? []).filter((i) => validCents(i.newCents) && i.newCents !== i.currentCents),
  options: (preview.value?.options ?? []).filter((o) => validCents(o.newCents) && o.newCents !== o.currentCents),
}));
const changedCount = computed(() => changedRows.value.items.length + changedRows.value.options.length);

const saveBusy = ref(false);
const saveError = ref("");
const savedMessage = ref("");
const confirmingNow = ref(false);
// now: "Aplicar ahora" — aplica la propuesta en el momento, sin mirar la fecha del formulario.
async function saveList(now = false) {
  confirmingNow.value = false;
  if (!preview.value) return;
  if (!listForm.name.trim()) {
    saveError.value = "La tarifa necesita un nombre";
    return;
  }
  const invalid = [...preview.value.items, ...preview.value.options].find((r) => !validCents(r.newCents));
  if (invalid) {
    saveError.value = `Precio no válido en «${invalid.name}»`;
    return;
  }
  saveBusy.value = true;
  saveError.value = "";
  try {
    const res = await useMutation(SAVE_MUTATION).mutate({
      input: {
        name: listForm.name.trim(),
        effectiveAt: now ? new Date().toISOString() : new Date(listForm.effectiveAt).toISOString(),
        applyNow: now,
        items: changedRows.value.items.map((i) => ({ menuItemId: i.menuItemId, priceCents: i.newCents })),
        options: changedRows.value.options.map((o) => ({ optionId: o.optionId, priceDeltaCents: o.newCents })),
      },
    });
    const applied = res?.data?.savePriceList?.status === "APLICADA";
    savedMessage.value = applied
      ? `«${listForm.name.trim()}» aplicada: la carta ya tiene los precios nuevos.`
      : `«${listForm.name.trim()}» programada para el ${formatDate(new Date(listForm.effectiveAt).toISOString())}.`;
    preview.value = null;
    if (revertFrom.value) closeRevert(); // vuelve el formulario a la subida por % de siempre
    draftNote.value = "";
    // El servidor borra el borrador al guardar la tarifa.
    await Promise.all([refetchLists(), refetchDraft()]);
  } catch (err: any) {
    saveError.value = err?.message ?? "No se pudo guardar la tarifa";
  } finally {
    saveBusy.value = false;
  }
}

// --- Borrador de la propuesta ---
interface DraftRow { id: string; currentCents: number; newCents: number }
interface PriceDraftView {
  categoryIds: string[] | null;
  percent: number;
  roundTo: number;
  includeOptions: boolean;
  name: string;
  effectiveAt: string;
  revertPriceListId: string | null;
  revertPriceListName: string | null;
  items: DraftRow[];
  options: DraftRow[];
  updatedAt: string;
  updatedByName: string | null;
}
const { result: draftResult, refetch: refetchDraft } = useQuery<{ priceDraft: PriceDraftView | null }>(DRAFT_QUERY, null, {
  fetchPolicy: "cache-and-network",
});
const draft = computed(() => draftResult.value?.priceDraft ?? null);
const draftBusy = ref(false);
const draftNote = ref("");

// Al entrar, si hay borrador, se abre solo: controles, tabla con los retoques, nombre y fecha.
let draftRestored = false;
watch(
  [draft, categories],
  async ([d, cats]) => {
    if (draftRestored || !d || !cats.length || preview.value) return;
    draftRestored = true;
    const known = new Set(cats.map((c) => c.id));
    const ids = (d.categoryIds ?? cats.map((c) => c.id)).filter((id) => known.has(id));
    if (!ids.length) return;
    increase.categoryIds = ids;
    increase.percent = d.percent;
    increase.roundTo = d.roundTo;
    increase.includeOptions = d.includeOptions;
    if (d.name) listForm.name = d.name;
    if (d.effectiveAt) listForm.effectiveAt = d.effectiveAt;
    if (d.revertPriceListId) {
      revertFrom.value = { id: d.revertPriceListId, name: d.revertPriceListName ?? "una tarifa anterior" };
      await loadRevertPreview(d.revertPriceListId);
    } else {
      await loadPreview();
    }
    // (TS da por hecho que sigue en null tras el await.)
    const restored = preview.value as { items: PreviewItem[]; options: PreviewOption[] } | null;
    if (!restored) return;
    // Solo se recuperan los precios de las filas cuyo precio actual no ha cambiado desde el borrador;
    // las demas quedan con el calculo nuevo.
    let recalculated = 0;
    const overlay = (rows: PreviewRow[], saved: DraftRow[], idOf: (r: any) => string) => {
      const byId = new Map(saved.map((r) => [r.id, r]));
      for (const row of rows) {
        const s = byId.get(idOf(row));
        if (!s) continue;
        if (s.currentCents === row.currentCents) row.newCents = s.newCents;
        else recalculated++;
      }
    };
    overlay(restored.items, d.items, (r: PreviewItem) => r.menuItemId);
    overlay(restored.options, d.options, (r: PreviewOption) => r.optionId);
    draftNote.value =
      sentence(`Abierto el borrador del ${formatDate(d.updatedAt)}`) +
      (recalculated
        ? ` ${recalculated} ${recalculated === 1 ? "precio ha cambiado" : "precios han cambiado"} en la carta desde entonces y se ${recalculated === 1 ? "ha" : "han"} recalculado.`
        : "");
  },
  { immediate: true }
);

async function saveDraft() {
  if (!preview.value) return;
  const invalid = [...preview.value.items, ...preview.value.options].find((r) => !validCents(r.newCents));
  if (invalid) {
    saveError.value = `Precio no válido en «${invalid.name}»`;
    return;
  }
  draftBusy.value = true;
  saveError.value = "";
  try {
    const all = increase.categoryIds.length === categories.value.length;
    await useMutation(SAVE_DRAFT_MUTATION).mutate({
      input: {
        categoryIds: all ? null : increase.categoryIds,
        percent: Number(increase.percent) || 0,
        roundTo: increase.roundTo,
        includeOptions: increase.includeOptions,
        name: listForm.name.trim(),
        effectiveAt: listForm.effectiveAt,
        revertPriceListId: revertFrom.value?.id ?? null,
        items: preview.value.items.map((i) => ({ id: i.menuItemId, currentCents: i.currentCents, newCents: i.newCents })),
        options: preview.value.options.map((o) => ({ id: o.optionId, currentCents: o.currentCents, newCents: o.newCents })),
      },
    });
    draftNote.value = "";
    await refetchDraft();
  } catch (err: any) {
    saveError.value = err?.message ?? "No se pudo guardar el borrador";
  } finally {
    draftBusy.value = false;
  }
}

async function discardDraft() {
  draftBusy.value = true;
  saveError.value = "";
  try {
    await useMutation(DELETE_DRAFT_MUTATION).mutate();
    draftNote.value = "";
    await refetchDraft();
  } catch (err: any) {
    saveError.value = err?.message ?? "No se pudo descartar el borrador";
  } finally {
    draftBusy.value = false;
  }
}

// --- Ofertas ---
const { result: offersResult, refetch: refetchOffers } = useQuery<{ offers: OfferView[] }>(OFFERS_QUERY, null, () => ({
  fetchPolicy: "cache-and-network",
  enabled: view.value === "ofertas",
}));
const offers = computed(() => offersResult.value?.offers ?? []);
const appliedLists = computed(() => priceLists.value.filter((l) => l.status === "APLICADA"));
type OfferForm = Omit<OfferView, "id" | "priceListName" | "runningNow"> & { id: string | null };
const offerForm = ref<OfferForm | null>(null);
const offerError = ref("");
const deletingOffer = ref<string | null>(null);
const productFilter = ref("");
const allProducts = computed(() => categories.value.flatMap((c) => c.items));
const filteredProducts = computed(() => {
  const q = productFilter.value.trim().toLowerCase();
  const chosen = offerForm.value?.menuItemIds ?? [];
  // Los elegidos siempre a la vista, aunque no casen con la busqueda.
  return allProducts.value.filter((i) => !q || i.name.toLowerCase().includes(q) || chosen.includes(i.id));
});

function startOffer(o?: OfferView) {
  offerError.value = "";
  productFilter.value = "";
  // La tarifa anterior a la vigente es la eleccion habitual ("volvemos a los precios de 2026").
  const previous = appliedLists.value.find((l) => !l.current) ?? appliedLists.value[0];
  offerForm.value = o
    ? {
        id: o.id,
        name: o.name,
        active: o.active,
        kind: o.kind,
        priceListId: o.priceListId,
        percent: o.percent,
        fixedCents: o.fixedCents,
        scope: o.scope,
        categoryIds: [...o.categoryIds],
        menuItemIds: [...o.menuItemIds],
        weekdays: [...o.weekdays],
        from: o.from,
        to: o.to,
        startDate: o.startDate,
        endDate: o.endDate,
      }
    : {
        id: null,
        name: previous ? `De 8 a 11, ${previous.name.toLowerCase()}` : "",
        active: true,
        kind: previous ? "TARIFA" : "PORCENTAJE",
        priceListId: previous?.id ?? null,
        percent: 10,
        fixedCents: null,
        scope: "TODO",
        categoryIds: [],
        menuItemIds: [],
        weekdays: [1, 2, 3, 4, 5, 6, 7],
        from: "08:00",
        to: "11:00",
        startDate: null,
        endDate: null,
      };
}
async function saveOffer() {
  const f = offerForm.value;
  if (!f) return;
  saveBusy.value = true;
  offerError.value = "";
  try {
    // Campo a campo: al editar, el formulario viene de la oferta del servidor (con __typename,
    // priceListName, runningNow), y un campo de mas en el input hace que GraphQL rechace la peticion (400).
    await useMutation(SAVE_OFFER_MUTATION).mutate({
      id: f.id,
      input: {
        name: f.name,
        active: f.active,
        kind: f.kind,
        scope: f.scope,
        categoryIds: f.categoryIds,
        menuItemIds: f.menuItemIds,
        weekdays: f.weekdays,
        from: f.from,
        to: f.to,
        priceListId: f.kind === "TARIFA" ? f.priceListId : null,
        percent: f.kind === "PORCENTAJE" ? Number(f.percent) : null,
        fixedCents: f.kind === "PRECIO_FIJO" ? Number(f.fixedCents) : null,
        startDate: f.startDate || null,
        endDate: f.endDate || null,
      },
    });
    offerForm.value = null;
    await refetchOffers();
  } catch (err: any) {
    offerError.value = err?.message ?? "No se pudo guardar la oferta";
  } finally {
    saveBusy.value = false;
  }
}
async function removeOffer(id: string) {
  saveBusy.value = true;
  try {
    await useMutation(DELETE_OFFER_MUTATION).mutate({ id });
    deletingOffer.value = null;
    await refetchOffers();
  } finally {
    saveBusy.value = false;
  }
}
function daysLabel(days: number[]) {
  if (days.length === 7) return "todos los días";
  if (days.join() === "1,2,3,4,5") return "de lunes a viernes";
  if (days.join() === "6,7") return "fines de semana";
  return days.map((d) => WEEKDAY_NAMES[d - 1].slice(0, 3).toLowerCase()).join(", ");
}
function offerSummary(o: OfferView) {
  const what =
    o.kind === "TARIFA" ? `Precios de «${o.priceListName ?? "?"}»` : o.kind === "PORCENTAJE" ? `−${o.percent} %` : `A ${formatPrice(o.fixedCents ?? 0)}`;
  const scope =
    o.scope === "TODO"
      ? "toda la carta"
      : o.scope === "CATEGORIAS"
        ? categories.value.filter((c) => o.categoryIds.includes(c.id)).map((c) => c.name).join(", ")
        : allProducts.value.filter((i) => o.menuItemIds.includes(i.id)).map((i) => i.name).join(", ");
  const dates = o.startDate || o.endDate ? ` · ${o.startDate ? `desde el ${shortDate(o.startDate)}` : ""}${o.startDate && o.endDate ? " " : ""}${o.endDate ? `hasta el ${shortDate(o.endDate)}` : ""}` : "";
  return `${what} · ${scope} · ${daysLabel(o.weekdays)} de ${o.from} a ${o.to}${dates}`;
}
function shortDate(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
}

// --- Tarifas ---
const openList = ref<string | null>(null);
const cancelling = ref<string | null>(null);
async function cancelList(id: string) {
  saveBusy.value = true;
  try {
    await useMutation(CANCEL_MUTATION).mutate({ id });
    cancelling.value = null;
    await refetchLists();
  } finally {
    saveBusy.value = false;
  }
}
const badgeLabel = (l: PriceListView) =>
  l.current ? "Vigente" : l.status === "PROGRAMADA" ? "Programada" : l.status === "CANCELADA" ? "Cancelada" : "Anterior";
const badgeClass = (l: PriceListView) => (l.current ? "current" : l.status === "PROGRAMADA" ? "scheduled" : "");

watch(view, (v) => {
  if (v === "historial") refetchHistory();
  if (v === "tarifas") refetchLists();
  if (v === "ofertas") refetchOffers();
});

// --- Utilidades ---
function validCents(n: unknown) {
  return typeof n === "number" && Number.isInteger(n) && n >= 0;
}
function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
// Pesos por euro de la configuracion («Panel»): solo como referencia en «Subida» y «Tarifas».
const copPerEur = useCopPerEur();
function formatEur(cents: number, sign = "") {
  return `≈ ${sign}${(cents / copPerEur.value).toLocaleString("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function pct(from: number, to: number) {
  if (!from) return "";
  const p = ((to - from) / from) * 100;
  return `${p > 0 ? "+" : "−"}${Math.abs(p).toLocaleString("es-CO", { maximumFractionDigits: 1 })} %`;
}
function diffLabel(row: PreviewRow) {
  if (!validCents(row.newCents)) return "—";
  if (row.newCents === row.currentCents) return "igual";
  const diff = row.newCents - row.currentCents;
  return `${diff > 0 ? "+" : "−"}${formatPrice(Math.abs(diff))} (${pct(row.currentCents, row.newCents) || "nuevo"})`;
}
const diffClass = (row: PreviewRow) => (row.newCents > row.currentCents ? "up" : row.newCents < row.currentCents ? "down" : "muted");
// Cierra con punto sin duplicarlo ("1:42 p. m." ya acaba en punto).
function sentence(text: string) {
  return text.endsWith(".") ? text : `${text}.`;
}
function formatDate(iso: string) {
  return new Date(iso).toLocaleString("es-CO", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
}
</script>

<style scoped>
.pricing { display: flex; flex-direction: column; gap: 16px; }
@media (min-width: 1000px) and (orientation: landscape) {
  .pricing {
    --wide-width: var(--staff-wide, min(1160px, calc(100vw - 40px)));
    width: var(--wide-width);
    margin-left: calc((100% - var(--wide-width)) / 2);
  }
}
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.stack { display: flex; flex-direction: column; gap: 12px; }
.error { margin: 0; color: var(--danger); }
.notice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
  font-size: 14px;
}
.muted.sub { display: block; font-size: 12.5px; }
.field { display: flex; flex-direction: column; gap: 4px; }
.check { display: inline-flex; align-items: center; gap: 8px; font-size: 14px; cursor: pointer; }
.check input { margin: 0; }

/* --- Subida --- */
.controls { display: flex; flex-direction: column; gap: 12px; }
.categories { display: flex; flex-wrap: wrap; gap: 6px; }
.chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  font-size: 13.5px;
  cursor: pointer;
  user-select: none;
}
.chip:hover { border-color: var(--border-strong); }
.chip.active { border-color: var(--accent); background: var(--accent-soft); color: var(--on-accent-soft); font-weight: 600; }
.chip:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.control-row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 12px 16px; }
.control-row .check { padding-bottom: 10px; }
.percent input { width: 90px; }
.suffix-input { display: inline-flex; align-items: center; gap: 6px; }

.table { padding: 0; overflow: hidden; }
.analysis { display: flex; flex-direction: column; gap: 14px; }
.tr {
  display: grid;
  grid-template-columns: minmax(0, 2.2fr) minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.3fr);
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--border);
}
.tr:last-child { border-bottom: none; }
.th { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); padding-block: 12px; }
.subhead { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); background: color-mix(in srgb, var(--text) 3%, transparent); }
.tr.same .product strong { font-weight: 500; color: var(--text-muted); }
.num { text-align: right; }
.product { min-width: 0; }
.cell-label { display: none; }
.price-input { width: 110px; max-width: 100%; text-align: right; padding-block: 6px; }
.up { color: var(--danger); font-weight: 600; }
.down { color: var(--accent); font-weight: 600; }

.save { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 12px; align-items: end; }
.save-actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.save .error { grid-column: 1 / -1; }
.summary { margin: 0; }
.revert-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.revert-head .summary { flex: 1; min-width: 260px; }
.revert-head .summary .muted { display: block; font-size: 13.5px; }
.save-actions .summary { flex: 1; min-width: 240px; }
.save-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.link-button { padding: 0; border: none; background: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }
.link-button:disabled { opacity: 0.5; cursor: default; }

/* --- Ofertas --- */
.offers-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; }
.offers-head .summary { flex: 1; min-width: 260px; }
.offer-form { display: flex; flex-direction: column; gap: 12px; }
.offer-grid { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.offer-grid > .field { flex: 1 1 170px; }
.offer-grid > .field:first-child { flex: 2 1 280px; }
.product-pick { display: flex; flex-direction: column; gap: 8px; }
.product-pick input[type="search"] { max-width: 320px; }
.product-chips { max-height: 160px; overflow-y: auto; padding: 2px; }
.chip.day { min-width: 34px; justify-content: center; padding-inline: 8px; }
.offer-card { display: flex; align-items: center; gap: 12px; padding: 12px 16px; }
.offer-card.paused .offer-info { opacity: 0.6; }
.offer-info { flex: 1; min-width: 0; }

/* --- Tarifas --- */
.list-card { padding: 0; overflow: hidden; }
.list-head {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 16px;
  border: none;
  background: none;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.list-head:hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
.list-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.list-title { flex: 1; min-width: 0; }
.chev { flex-shrink: 0; color: var(--text-muted); transition: transform 0.2s ease; }
.chev.open { transform: rotate(90deg); }
.badge {
  flex-shrink: 0;
  padding: 2px 10px;
  border-radius: 999px;
  border: 1px solid var(--border-strong);
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 600;
}
.badge.current { border-color: var(--accent); background: var(--accent-soft); color: var(--on-accent-soft); }
.badge.scheduled { border-color: var(--accent); color: var(--accent); }
.list-body { display: flex; flex-direction: column; gap: 10px; padding: 0 16px 14px 42px; }
.entries {
  list-style: none;
  margin: 0;
  padding: 0;
  columns: 2 280px;
  column-gap: 32px;
}
.eur { color: var(--text-muted); opacity: 0.75; font-size: 12px; margin-left: 6px; white-space: nowrap; }
.entries li { display: flex; justify-content: space-between; gap: 10px; padding: 4px 0; font-size: 14px; break-inside: avoid; border-bottom: 1px dashed var(--border); }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
/* Editar / borrar oferta: solo el icono, sin borde (como en Carta) */
.icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}
.icon-button:hover { color: var(--text); background: var(--accent-soft); }
.icon-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }

/* --- Historial --- */
.history-pick { max-width: 360px; }
.history .tr { grid-template-columns: minmax(0, 1.2fr) minmax(0, 1.6fr) minmax(0, 1.6fr) minmax(0, 1.4fr); }
.history.single .tr { grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr) minmax(0, 1.6fr); }

@media (max-width: 760px) {
  .th { display: none; }
  .tr, .history .tr { grid-template-columns: 1fr 1fr; gap: 6px 12px; }
  .product { grid-column: 1 / -1; }
  .num { text-align: left; }
  .cell-label { display: block; font-size: 11.5px; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.04em; }
  .price-input { width: 88px; }
  .save { grid-template-columns: 1fr; }
  .offer-card { flex-wrap: wrap; }
  .list-body { padding-left: 16px; }
}
</style>
