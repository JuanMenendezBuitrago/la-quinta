<template>
  <section class="suppliers">
    <!-- En la cabecera de la seccion, a la derecha (solo en cliente: Teleport fuera de #teleports no se renderiza en SSR) -->
    <ClientOnly>
      <Teleport to="#staff-hero-actions">
        <button class="button" type="button" @click="startCreate">+ Proveedor</button>
      </Teleport>
    </ClientOnly>

    <SegmentedControl
      v-model="view"
      aria-label="Vista"
      :options="views"
    />
    <p v-if="loadError" class="error">{{ loadError }}</p>

    <Transition :name="swapName" mode="out-in">
      <CostChanges v-if="view === 'cambios'" @open-supplier="openSupplier" />

      <!-- ===================== Comparar precios ===================== -->
      <div v-else-if="view === 'comparar'" class="compare">
        <label class="search">
          <Search :size="16" :stroke-width="1.8" aria-hidden="true" />
          <input v-model="search" type="search" placeholder="Busca un producto: leche, vasos, café…" aria-label="Buscar producto" />
        </label>
        <EmptyState v-if="!allPrices.length" :icon="Scale" title="Aún no hay precios">
          Añade un proveedor y los precios de lo que le compras: aquí podrás compararlos entre proveedores.
        </EmptyState>
        <EmptyState v-else-if="!compareRows.length" :icon="Search" title="Ningún precio coincide" compact />
        <div v-else class="table card" role="table" aria-label="Precios de los proveedores">
          <div class="tr th" role="row">
            <span role="columnheader">Producto</span>
            <span role="columnheader">Proveedor</span>
            <span role="columnheader" class="num">Precio</span>
            <span role="columnheader" class="num">Actualizado</span>
          </div>
          <button v-for="row in compareRows" :key="row.id" class="tr row-btn" type="button" role="row" @click="openSupplier(row.supplierId)">
            <span role="cell">
              <strong>{{ row.product }}</strong>
              <span v-if="row.presentation" class="muted"> · {{ row.presentation }}</span>
              <span v-if="row.supply" class="muted sub">{{ row.supply.name }}</span>
              <span v-if="row.notes" class="muted sub">{{ row.notes }}</span>
            </span>
            <span role="cell">{{ row.supplierName }}</span>
            <span role="cell" class="num tabular-nums">
              <span :class="{ cheapest: row.cheapest }">{{ formatCop(row.priceCents) }}</span>
              <span v-if="row.unitCost != null" class="muted sub">{{ formatUnitCost(row.unitCost, row.supply!.unit) }}</span>
            </span>
            <span role="cell" class="num muted">{{ formatDay(row.priceUpdatedAt) }}</span>
          </button>
        </div>
        <p v-if="compareRows.length" class="muted hint">
          En verde, el más barato por unidad de cada insumo; sin enlazar, entre los de igual nombre y presentación. Pulsa una fila para ir al proveedor.
        </p>
      </div>

      <!-- ===================== Proveedores ===================== -->
      <div v-else class="wide-layout">
        <div class="wide-main">
          <!-- Alta -->
          <form v-if="creating" class="card stack" @submit.prevent="create">
            <h3>Nuevo proveedor</h3>
            <SupplierInfoFields :form="newForm" />
            <p v-if="formError" class="error">{{ formError }}</p>
            <div class="actions">
              <button class="button" type="submit" :disabled="busy || !newForm.name.trim()">Crear</button>
              <button class="button secondary" type="button" @click="creating = false">Cancelar</button>
            </div>
          </form>

          <EmptyState v-else-if="!selected" :icon="Truck" title="Elige un proveedor">O añade uno con «+ Proveedor».</EmptyState>

          <!-- Ficha del proveedor -->
          <div v-else class="card stack detail">
            <div class="detail-head">
              <div v-if="!editingInfo" class="info">
                <h3 class="name-line">
                  {{ selected.name }}
                  <span class="kind-chip"><component :is="kindOf(selected).icon" :size="13" :stroke-width="1.8" aria-hidden="true" /> {{ kindOf(selected).label }}</span>
                </h3>
                <p v-if="selected.contactName || selected.phone || selected.email" class="contact">
                  <span v-if="selected.contactName">{{ selected.contactName }}</span>
                  <a v-if="selected.phone" :href="`tel:${selected.phone.replace(/[^\d+]/g, '')}`"><Phone :size="14" :stroke-width="1.8" aria-hidden="true" /> {{ selected.phone }}</a>
                  <a v-if="selected.email" :href="`mailto:${selected.email}`"><Mail :size="14" :stroke-width="1.8" aria-hidden="true" /> {{ selected.email }}</a>
                </p>
                <p v-if="selected.notes" class="muted notes">{{ selected.notes }}</p>
              </div>
              <form v-else class="info-form" @submit.prevent="saveInfo">
                <SupplierInfoFields :form="infoForm" />
                <div class="actions">
                  <button class="button" type="submit" :disabled="busy || !infoForm.name.trim()">Guardar</button>
                  <button class="button secondary" type="button" @click="editingInfo = false">Cancelar</button>
                </div>
              </form>
              <div v-if="!editingInfo" class="head-actions">
                <button class="icon-button" type="button" aria-label="Editar datos" title="Editar datos" @click="startEditInfo">
                  <Pencil :size="16" :stroke-width="1.8" aria-hidden="true" />
                </button>
                <button class="icon-button danger" type="button" aria-label="Eliminar proveedor" title="Eliminar proveedor" @click="confirmingDelete = true">
                  <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
                </button>
              </div>
            </div>
            <p v-if="confirmingDelete" class="confirm">
              ¿Eliminar {{ selected.name }} con sus {{ selected.prices.length }} precios y {{ selected.files.length }} archivos? No se puede deshacer.
              <button class="button secondary small danger" type="button" :disabled="busy" @click="remove">Sí, eliminar</button>
              <button class="button secondary small" type="button" @click="confirmingDelete = false">No</button>
            </p>

            <!-- Precios -->
            <section class="block">
              <h4>Precios ({{ selected.prices.length }})</h4>
              <ul v-if="selected.prices.length" class="prices">
                <li v-for="p in selected.prices" :key="p.id" class="price">
                  <form v-if="editingPriceId === p.id" class="price-edit" @submit.prevent="savePriceData(p)" @keydown.esc="editingPriceId = null">
                    <input v-model="priceEdit.product" required maxlength="120" :placeholder="words.item" :aria-label="words.item" />
                    <input v-model="priceEdit.presentation" maxlength="60" :placeholder="words.format" :aria-label="words.format" />
                    <input v-model="priceEdit.notes" maxlength="200" placeholder="Notas" aria-label="Notas" />
                    <button class="icon-button small accent" type="submit" aria-label="Guardar" title="Guardar" :disabled="busy || !priceEdit.product.trim()">
                      <Check :size="15" :stroke-width="2.2" aria-hidden="true" />
                    </button>
                    <button class="icon-button small" type="button" aria-label="Cancelar" title="Cancelar" @click="editingPriceId = null">
                      <X :size="14" :stroke-width="2" aria-hidden="true" />
                    </button>
                  </form>
                  <div v-else class="price-main">
                    <strong>{{ p.product }}</strong><span v-if="p.presentation" class="muted"> · {{ p.presentation }}</span>
                    <button class="icon-button tiny" type="button" :aria-label="words.edit" :title="words.edit" :disabled="busy" @click="startEditPrice(p)">
                      <Pencil :size="13" :stroke-width="1.8" aria-hidden="true" />
                    </button>
                    <span v-if="p.notes" class="muted sub">{{ p.notes }}</span>
                    <button v-if="linkingId !== p.id && (p.supplyId || sellsProducts)" class="supply-link" :class="{ on: p.supplyId }" type="button" :disabled="busy" @click="startLink(p)">
                      <component :is="p.supplyId ? Link2 : Link2Off" :size="13" :stroke-width="1.8" aria-hidden="true" />
                      <template v-if="supplyOf(p)">
                        {{ supplyOf(p)!.name }} · {{ formatUnitCost(p.priceCents / p.packQty!, supplyOf(p)!.unit) }}<template v-if="p.main"> · habitual</template>
                      </template>
                      <template v-else-if="suggestions.get(p.id)">¿Es «{{ suggestions.get(p.id)!.name }}»?</template>
                      <template v-else>Enlazar con un insumo</template>
                    </button>
                  </div>
                  <label class="price-field">
                    <span class="visually-hidden">Precio de {{ p.product }}</span>
                    <span class="money"><span aria-hidden="true">$</span>
                      <input type="number" inputmode="numeric" min="0" step="1" :value="p.priceCents" :disabled="busy" @change="savePrice(p, ($event.target as HTMLInputElement).value)" />
                    </span>
                    <span class="muted was">
                      <template v-if="p.previousPriceCents != null">antes {{ formatCop(p.previousPriceCents) }} · </template>{{ formatDay(p.priceUpdatedAt) }}
                    </span>
                  </label>
                  <button class="icon-button small" type="button" :aria-label="`Quitar ${p.product}`" title="Quitar precio" :disabled="busy" @click="deletePrice(p)">
                    <Trash2 :size="14" :stroke-width="1.8" aria-hidden="true" />
                  </button>
                  <SupplierPriceLink
                    v-if="linkingId === p.id"
                    :price="p"
                    :supplies="linkable"
                    :suggested="suggestions.get(p.id) ?? null"
                    :recheck="recheckLink"
                    :busy="busy"
                    @save="saveLink(p, $event)"
                    @unlink="unlink(p)"
                    @close="linkingId = null"
                  />
                </li>
              </ul>
              <p v-else class="muted hint">Apunta {{ sellsProducts ? "lo que le compras y a qué precio" : "los servicios que te presta y lo que cobra" }}. Si cambia, cámbialo aquí y se guarda el anterior.</p>
              <form class="add-price" @submit.prevent="addPrice">
                <input v-model="priceForm.product" :placeholder="words.item" maxlength="120" :aria-label="words.item" required />
                <input v-model="priceForm.presentation" :placeholder="words.formatHint" maxlength="60" :aria-label="words.format" />
                <input v-model="priceForm.price" type="number" inputmode="numeric" min="0" step="1" placeholder="Precio" aria-label="Precio" required />
                <button class="button secondary" type="submit" :disabled="busy || !priceForm.product.trim() || priceForm.price === ''">Añadir</button>
              </form>
            </section>

            <!-- Archivos -->
            <section class="block">
              <div class="block-head">
                <h4>Archivos ({{ selected.files.length }})</h4>
                <label class="button secondary small" :class="{ disabled: uploading }">
                  <Upload :size="15" :stroke-width="1.8" aria-hidden="true" />
                  {{ uploading ? "Subiendo…" : "Subir archivo" }}
                  <input type="file" :accept="FILE_ACCEPT" class="visually-hidden" :disabled="uploading" @change="uploadFile" />
                </label>
              </div>
              <ul v-if="selected.files.length" class="files">
                <li v-for="f in selected.files" :key="f.id">
                  <component :is="fileIcon(f.mimeType)" :size="18" :stroke-width="1.8" aria-hidden="true" class="file-icon" />
                  <span class="file-text">
                    <button class="link-button file-name" type="button" :disabled="openingId === f.id" @click="openFile(f)">{{ f.fileName }}</button>
                    <span class="muted sub">
                      {{ formatSize(f.size) }} · {{ formatDay(f.uploadedAt) }}<template v-if="f.uploadedByName"> · {{ f.uploadedByName }}</template>
                    </span>
                  </span>
                  <template v-if="confirmingFileId === f.id">
                    <button class="button secondary small danger" type="button" :disabled="busy" @click="deleteFile(f)">Eliminar</button>
                    <button class="button secondary small" type="button" @click="confirmingFileId = null">No</button>
                  </template>
                  <button v-else class="icon-button small" type="button" :aria-label="`Eliminar ${f.fileName}`" title="Eliminar archivo" :disabled="busy" @click="confirmingFileId = f.id">
                    <Trash2 :size="14" :stroke-width="1.8" aria-hidden="true" />
                  </button>
                </li>
              </ul>
              <p v-else class="muted hint">Sube sus listas de precios, catálogos o facturas: PDF, Excel, CSV, Word o fotos (hasta 20 MB). Solo los ve gestión.</p>
            </section>
            <p v-if="formError" class="error">{{ formError }}</p>
          </div>
        </div>

        <!-- Listado -->
        <aside class="wide-aside wide-aside--sticky list">
          <input v-if="suppliers.length > 6" v-model="listFilter" type="search" placeholder="Buscar proveedor" aria-label="Buscar proveedor" />
          <SegmentedControl v-if="hasKinds" v-model="kindFilter" aria-label="Filtrar proveedores" :options="KIND_FILTERS" />
          <p v-if="loading && !suppliers.length" class="muted">Cargando…</p>
          <button
            v-for="s in filteredSuppliers"
            :key="s.id"
            type="button"
            class="card list-row"
            :class="{ on: s.id === selectedId }"
            @click="select(s.id)"
          >
            <component :is="kindOf(s).icon" :size="18" :stroke-width="1.8" :aria-label="kindOf(s).label" class="kind-icon" />
            <span class="list-text">
              <strong>{{ s.name }}</strong>
              <span class="muted">{{ countLabel(s) }}</span>
            </span>
          </button>
          <EmptyState v-if="!loading && !suppliers.length" :icon="Truck" title="Aún no hay proveedores" compact />
        </aside>
      </div>
    </Transition>
  </section>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Check, FileSpreadsheet, FileText, File as FileIcon, History, ImageIcon, Link2, Link2Off, Mail, Pencil, Phone, Scale, Search, Trash2, Truck, Upload, X } from "lucide-vue-next";
import CostChanges from "~/components/CostChanges.vue";
import EmptyState from "~/components/EmptyState.vue";
import SegmentedControl from "~/components/SegmentedControl.vue";
import SupplierInfoFields, { KIND_OPTIONS, type SupplierInfoForm, type SupplierKind } from "~/components/SupplierInfoFields.vue";
import SupplierPriceLink from "~/components/SupplierPriceLink.vue";
import { formatCop, formatUnitCost, LINK_SUPPLIER_PRICE, PREPARATIONS_QUERY, SUPPLIES_QUERY, useRefreshCostAlerts, type Preparation, type Supply } from "~/composables/useInventory";
import { useShownStaffBadges } from "~/composables/useStaffSections";
import { suggestSupply } from "~/utils/supplyLink";

interface SupplierPrice {
  id: string;
  product: string;
  presentation: string | null;
  priceCents: number;
  notes: string | null;
  previousPriceCents: number | null;
  priceUpdatedAt: string;
  /** Insumo que es y cuanto trae (en su unidad base); null, sin enlazar. */
  supplyId: string | null;
  packQty: number | null;
  /** Fija el coste de su insumo. */
  main: boolean;
}
interface SupplierFile {
  id: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedByName: string | null;
}
interface Supplier {
  id: string;
  name: string;
  kind: SupplierKind;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  prices: SupplierPrice[];
  files: SupplierFile[];
}

const FIELDS = `
  id name kind contactName phone email notes
  prices { id product presentation priceCents notes previousPriceCents priceUpdatedAt supplyId packQty main }
  files { id fileName mimeType size uploadedAt uploadedByName }
`;
const SUPPLIERS_QUERY = gql`query Suppliers { suppliers { ${FIELDS} } }`;
// Cada mutacion devuelve el proveedor entero: Apollo actualiza la cache por su id.
const M = {
  create: gql`mutation ($input: SupplierInput!) { createSupplier(input: $input) { ${FIELDS} } }`,
  update: gql`mutation ($id: ID!, $input: SupplierInput!) { updateSupplier(id: $id, input: $input) { ${FIELDS} } }`,
  remove: gql`mutation ($id: ID!) { deleteSupplier(id: $id) }`,
  addPrice: gql`mutation ($supplierId: ID!, $input: SupplierPriceInput!) { addSupplierPrice(supplierId: $supplierId, input: $input) { ${FIELDS} } }`,
  updatePrice: gql`mutation ($supplierId: ID!, $priceId: ID!, $input: SupplierPriceInput!) { updateSupplierPrice(supplierId: $supplierId, priceId: $priceId, input: $input) { ${FIELDS} } }`,
  deletePrice: gql`mutation ($supplierId: ID!, $priceId: ID!) { deleteSupplierPrice(supplierId: $supplierId, priceId: $priceId) { ${FIELDS} } }`,
  unlinkPrice: gql`mutation ($supplierId: ID!, $priceId: ID!) { unlinkSupplierPrice(supplierId: $supplierId, priceId: $priceId) { ${FIELDS} } }`,
  deleteFile: gql`mutation ($supplierId: ID!, $fileId: ID!) { deleteSupplierFile(supplierId: $supplierId, fileId: $fileId) { ${FIELDS} } }`,
};

// Lo mismo que admite la API (por extension).
const FILE_ACCEPT = ".pdf,.xls,.xlsx,.ods,.csv,.doc,.docx,.odt,.txt,.jpg,.jpeg,.png,.webp";

type View = "proveedores" | "comparar" | "cambios";
const VIEW_ORDER: View[] = ["proveedores", "comparar", "cambios"];
const view = ref<View>("proveedores");
const swapName = ref("tab-swap-next");
watch(view, (now, old) => (swapName.value = VIEW_ORDER.indexOf(now) > VIEW_ORDER.indexOf(old) ? "tab-swap-next" : "tab-swap-prev"), { flush: "sync" });
const badges = useShownStaffBadges();
const refreshCostAlerts = useRefreshCostAlerts();
const views = computed(() => [
  { value: "proveedores" as const, label: "Proveedores", icon: Truck },
  { value: "comparar" as const, label: "Comparar precios", icon: Scale },
  { value: "cambios" as const, label: badges.value.proveedores ? `Cambios (${badges.value.proveedores})` : "Cambios", icon: History },
]);
const { result, loading, error, refetch } = useQuery<{ suppliers: Supplier[] }>(SUPPLIERS_QUERY, null, { fetchPolicy: "cache-and-network" });
const suppliers = computed(() => result.value?.suppliers ?? []);
const loadError = computed(() => (error.value ? "No se pudieron cargar los proveedores." : ""));

// Insumos, para enlazar cada precio con el suyo. Las elaboraciones no se compran: no se ofrecen.
const { result: suppliesResult, refetch: refetchSupplies } = useQuery<{ supplies: Supply[] }>(SUPPLIES_QUERY, null, { fetchPolicy: "cache-and-network" });
const { result: prepResult } = useQuery<{ preparations: Preparation[] }>(PREPARATIONS_QUERY, null, { fetchPolicy: "cache-and-network" });
const supplyById = computed(() => new Map((suppliesResult.value?.supplies ?? []).map((s) => [s.id, s])));
const supplyOf = (p: SupplierPrice) => (p.supplyId && p.packQty ? supplyById.value.get(p.supplyId) ?? null : null);
const linkable = computed(() => {
  const made = new Set((prepResult.value?.preparations ?? []).map((p) => p.supply.id));
  const linked = new Set(selected.value?.prices.map((p) => p.supplyId));
  return [...supplyById.value.values()].filter((s) => !made.has(s.id) && (s.active || linked.has(s.id)));
});
const suggestions = computed(() => {
  const found = new Map<string, Supply>();
  for (const p of selected.value?.prices ?? []) {
    const s = p.supplyId ? null : suggestSupply(p.product, linkable.value);
    if (s) found.set(p.id, s);
  }
  return found;
});

const listFilter = ref("");
// Productos o servicios: el filtro sale solo si hay de los dos. Los de «Ambos» salen en cualquiera.
const kindOf = (s: Supplier) => KIND_OPTIONS.find((k) => k.value === s.kind) ?? KIND_OPTIONS[0];
const KIND_FILTERS = [
  { value: "TODOS" as const, label: "Todos" },
  { value: "PRODUCTOS" as const, label: "Productos" },
  { value: "SERVICIOS" as const, label: "Servicios" },
];
const kindFilter = ref<(typeof KIND_FILTERS)[number]["value"]>("TODOS");
const hasKinds = computed(() => new Set(suppliers.value.map((s) => s.kind)).size > 1);
/** Sin tildes ni mayusculas, para buscar. */
const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const filteredSuppliers = computed(() => {
  const q = fold(listFilter.value);
  const kind = hasKinds.value ? kindFilter.value : "TODOS";
  return suppliers.value.filter((s) => (!q || fold(s.name).includes(q)) && (kind === "TODOS" || s.kind === kind || s.kind === "AMBOS"));
});
const unlinkedLabel = (s: Supplier) => {
  // Un servicio no es un insumo: no hay nada que enlazar.
  const n = s.kind === "SERVICIOS" ? 0 : s.prices.filter((p) => !p.supplyId).length;
  return n ? `${n} sin enlazar` : "";
};
const countLabel = (s: Supplier) =>
  [`${s.prices.length} ${s.prices.length === 1 ? "precio" : "precios"}`, unlinkedLabel(s), s.files.length ? `${s.files.length} ${s.files.length === 1 ? "archivo" : "archivos"}` : ""]
    .filter(Boolean)
    .join(" · ");

const selectedId = ref<string | null>(null);
const selected = computed(() => suppliers.value.find((s) => s.id === selectedId.value) ?? null);
const sellsProducts = computed(() => selected.value?.kind !== "SERVICIOS");
const words = computed(() =>
  sellsProducts.value
    ? { item: "Producto", format: "Presentación", formatHint: "Presentación (bolsa 1 kg…)", edit: "Editar producto, presentación y notas" }
    : { item: "Servicio", format: "Cada cuánto", formatHint: "Cada cuánto (mes, visita…)", edit: "Editar servicio, frecuencia y notas" }
);

const busy = ref(false);
const formError = ref("");
const creating = ref(false);
const emptyInfo = (): SupplierInfoForm => ({ name: "", kind: "PRODUCTOS", contactName: "", phone: "", email: "", notes: "" });
const newForm = reactive<SupplierInfoForm>(emptyInfo());
const editingInfo = ref(false);
const infoForm = reactive<SupplierInfoForm>(emptyInfo());
const confirmingDelete = ref(false);
const confirmingFileId = ref<string | null>(null);
const priceForm = reactive({ product: "", presentation: "", price: "" as string | number });
const editingPriceId = ref<string | null>(null);
const linkingId = ref<string | null>(null);
const recheckLink = ref(false);
const priceEdit = reactive({ product: "", presentation: "", notes: "" });

function select(id: string) {
  selectedId.value = id;
  creating.value = false;
  editingInfo.value = false;
  editingPriceId.value = null;
  linkingId.value = null;
  confirmingDelete.value = false;
  confirmingFileId.value = null;
  formError.value = "";
}
function openSupplier(id: string) {
  view.value = "proveedores";
  select(id);
}
function startCreate() {
  view.value = "proveedores";
  creating.value = true;
  formError.value = "";
  Object.assign(newForm, emptyInfo());
}

/** Ejecuta una mutacion y deja el error a la vista. Devuelve su resultado, o null si fallo. */
async function run(mutation: any, variables: Record<string, unknown>) {
  busy.value = true;
  formError.value = "";
  try {
    const res = await useMutation(mutation).mutate(variables);
    if (mutation === M.updatePrice || mutation === LINK_SUPPLIER_PRICE) refreshCostAlerts();
    return res;
  } catch (err: any) {
    formError.value = err?.message ?? "No se pudo guardar";
    return null;
  } finally {
    busy.value = false;
  }
}

const infoInput = (f: SupplierInfoForm) => ({
  name: f.name.trim(),
  kind: f.kind,
  contactName: f.contactName.trim() || null,
  phone: f.phone.trim() || null,
  email: f.email.trim() || null,
  notes: f.notes.trim() || null,
});

async function create() {
  const res = await run(M.create, { input: infoInput(newForm) });
  const id = (res as any)?.data?.createSupplier?.id;
  if (id) {
    await refetch();
    select(id);
  }
}
function startEditInfo() {
  if (!selected.value) return;
  const s = selected.value;
  Object.assign(infoForm, { name: s.name, kind: s.kind, contactName: s.contactName ?? "", phone: s.phone ?? "", email: s.email ?? "", notes: s.notes ?? "" });
  editingInfo.value = true;
}
async function saveInfo() {
  if (await run(M.update, { id: selectedId.value, input: infoInput(infoForm) })) editingInfo.value = false;
}
async function remove() {
  if (await run(M.remove, { id: selectedId.value })) {
    selectedId.value = null;
    await refreshLinked();
  }
  confirmingDelete.value = false;
}

const priceInput = (p: SupplierPrice, patch: Partial<{ product: string; presentation: string | null; priceCents: number; notes: string | null }>) => ({
  product: p.product,
  presentation: p.presentation,
  priceCents: p.priceCents,
  notes: p.notes,
  ...patch,
});
/** Los insumos toman su coste del precio habitual, que ademas puede haber pasado de un proveedor a otro. */
const refreshLinked = () => Promise.all([refetch(), refetchSupplies()]);

function startLink(p: SupplierPrice) {
  recheckLink.value = false;
  editingPriceId.value = null;
  linkingId.value = p.id;
}
async function saveLink(p: SupplierPrice, link: { supplyId: string; packQty: number; main: boolean }) {
  if (await run(LINK_SUPPLIER_PRICE, { supplierId: selectedId.value, priceId: p.id, ...link })) {
    linkingId.value = null;
    await refreshLinked();
  }
}
async function unlink(p: SupplierPrice) {
  if (await run(M.unlinkPrice, { supplierId: selectedId.value, priceId: p.id })) {
    linkingId.value = null;
    await refreshLinked();
  }
}

async function savePrice(p: SupplierPrice, value: string) {
  const price = Number(value);
  if (value === "" || !Number.isInteger(price) || price < 0) {
    formError.value = "Escribe el precio en pesos, sin decimales";
    return;
  }
  if (price === p.priceCents) return;
  const ok = await run(M.updatePrice, { supplierId: selectedId.value, priceId: p.id, input: priceInput(p, { priceCents: price }) });
  if (ok && p.main) await refetchSupplies();
}
function startEditPrice(p: SupplierPrice) {
  Object.assign(priceEdit, { product: p.product, presentation: p.presentation ?? "", notes: p.notes ?? "" });
  linkingId.value = null;
  editingPriceId.value = p.id;
}
async function savePriceData(p: SupplierPrice) {
  const ok = await run(M.updatePrice, {
    supplierId: selectedId.value,
    priceId: p.id,
    input: priceInput(p, { product: priceEdit.product.trim(), presentation: priceEdit.presentation.trim() || null, notes: priceEdit.notes.trim() || null }),
  });
  if (!ok) return;
  editingPriceId.value = null;
  // Otra presentacion puede traer otra cantidad, y con ella cambia el coste: que lo confirme.
  if (p.supplyId && (p.presentation ?? "") !== priceEdit.presentation.trim()) {
    recheckLink.value = true;
    linkingId.value = p.id;
  }
}
async function deletePrice(p: SupplierPrice) {
  if ((await run(M.deletePrice, { supplierId: selectedId.value, priceId: p.id })) && p.main) await refetchSupplies();
}
async function addPrice() {
  const price = Number(priceForm.price);
  if (!Number.isInteger(price) || price < 0) {
    formError.value = "Escribe el precio en pesos, sin decimales";
    return;
  }
  const ok = await run(M.addPrice, {
    supplierId: selectedId.value,
    input: { product: priceForm.product.trim(), presentation: priceForm.presentation.trim() || null, priceCents: price, notes: null },
  });
  if (ok) Object.assign(priceForm, { product: "", presentation: "", price: "" });
}

// --- Archivos: se suben y se descargan con la sesion (no son publicos) ---
const config = useRuntimeConfig();
const token = useCookie("lq_auth_token");
const apiBase = () => String(config.public.graphqlHttp).replace(/\/graphql\/?$/, "");
const authHeaders = (): Record<string, string> => (token.value ? { Authorization: `Bearer ${token.value}` } : {});
const uploading = ref(false);
const openingId = ref<string | null>(null);

async function uploadFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !selectedId.value) return;
  uploading.value = true;
  formError.value = "";
  try {
    const body = new FormData();
    body.append("file", file);
    const res = await fetch(`${apiBase()}/uploads/supplier-file?supplierId=${encodeURIComponent(selectedId.value)}`, {
      method: "POST",
      headers: authHeaders(),
      body,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error ?? "No se pudo subir el archivo");
    await refetch();
  } catch (err: any) {
    formError.value = err?.message ?? "No se pudo subir el archivo";
  } finally {
    uploading.value = false;
    input.value = "";
  }
}

/** PDF y fotos se abren en otra pestaña; el resto (Excel, Word...) se descarga. */
const viewable = (mime: string) => mime === "application/pdf" || mime.startsWith("image/");

async function openFile(f: SupplierFile) {
  if (!selectedId.value) return;
  formError.value = "";
  openingId.value = f.id;
  // La pestaña se abre ya (con el clic): abierta despues de esperar la descarga, el navegador la bloquearia.
  const tab = viewable(f.mimeType) ? window.open("", "_blank") : null;
  try {
    const res = await fetch(`${apiBase()}/uploads/supplier-file/${selectedId.value}/${f.id}`, { headers: authHeaders() });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? "No se pudo abrir el archivo");
    const url = URL.createObjectURL(await res.blob());
    if (tab) tab.location.href = url;
    else {
      const a = document.createElement("a");
      a.href = url;
      a.download = f.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err: any) {
    tab?.close();
    formError.value = err?.message ?? "No se pudo abrir el archivo";
  } finally {
    openingId.value = null;
  }
}
async function deleteFile(f: SupplierFile) {
  if (await run(M.deleteFile, { supplierId: selectedId.value, fileId: f.id })) confirmingFileId.value = null;
}

function fileIcon(mime: string) {
  if (mime.startsWith("image/")) return ImageIcon;
  if (/sheet|excel|csv/.test(mime)) return FileSpreadsheet;
  if (mime === "application/pdf" || /word|text/.test(mime)) return FileText;
  return FileIcon;
}
function formatSize(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("es-CO", { maximumFractionDigits: 1 })} MB`;
}
function formatDay(iso: string) {
  return new Date(iso).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" });
}

// --- Comparar precios: todos los precios de todos los proveedores, buscando por producto ---
const search = ref("");
const allPrices = computed(() =>
  suppliers.value.flatMap((s) =>
    s.prices.map((p) => {
      const supply = supplyOf(p);
      return { ...p, supplierId: s.id, supplierName: s.name, supply, unitCost: supply ? p.priceCents / p.packQty! : null };
    })
  )
);
const compareRows = computed(() => {
  const q = fold(search.value);
  const rows = allPrices.value.filter(
    (p) => !q || fold(p.product).includes(q) || fold(p.presentation ?? "").includes(q) || fold(p.supplierName).includes(q) || fold(p.supply?.name ?? "").includes(q)
  );
  // El mas barato de cada insumo, por unidad (sin enlazar: de los de igual nombre y presentacion), si
  // lo venden al menos dos proveedores.
  const key = (p: (typeof rows)[number]) => p.supply?.id ?? `${fold(p.product)}|${fold(p.presentation ?? "")}`;
  const cost = (p: (typeof rows)[number]) => p.unitCost ?? p.priceCents;
  const groups = new Map<string, typeof rows>();
  for (const p of rows) groups.set(key(p), [...(groups.get(key(p)) ?? []), p]);
  const cheapestIds = new Set<string>();
  for (const group of groups.values()) {
    if (new Set(group.map((p) => p.supplierId)).size < 2) continue;
    const min = Math.min(...group.map(cost));
    for (const p of group) if (cost(p) === min) cheapestIds.add(p.id);
  }
  return rows
    .map((p) => ({ ...p, cheapest: cheapestIds.has(p.id) }))
    .sort((a, b) => (a.supply?.name ?? a.product).localeCompare(b.supply?.name ?? b.product, "es") || cost(a) - cost(b));
});
</script>

<style scoped>
.suppliers { display: flex; flex-direction: column; gap: 16px; }
@media (min-width: 1000px) and (orientation: landscape) {
  .suppliers {
    --wide-width: var(--staff-wide, min(1160px, calc(100vw - 40px)));
    width: var(--wide-width);
    margin-left: calc((100% - var(--wide-width)) / 2);
  }
}
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.error { margin: 0; color: var(--danger); }
.muted.sub { display: block; font-size: 12.5px; }
.hint { margin: 0; font-size: 13px; }

/* --- Comparar --- */
.compare { display: flex; flex-direction: column; gap: 12px; }
.search { display: flex; align-items: center; gap: 8px; max-width: 460px; padding: 0 12px; border-radius: 8px; border: 1px solid var(--field-border); background: var(--surface); color: var(--text-muted); }
.search input { flex: 1; border: none !important; padding-left: 0 !important; background: none !important; outline: none; }
.table { padding: 0; overflow: hidden; }
.tr {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1.2fr) 120px 130px;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}
.th { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
.row-btn { width: 100%; border: none; border-bottom: 1px solid var(--border); background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.row-btn:hover { background: color-mix(in srgb, var(--text) 4%, transparent); }
.row-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.num { text-align: right; }
.cheapest { padding: 2px 8px; border-radius: 999px; background: var(--accent-soft); color: var(--on-accent-soft); font-weight: 700; }
@media (max-width: 760px) {
  .th { display: none; }
  .tr { grid-template-columns: 1fr auto; gap: 4px 12px; }
  .tr > :first-child { grid-column: 1 / -1; }
  .num { text-align: right; }
}

/* --- Ficha --- */
.stack { display: flex; flex-direction: column; gap: 12px; }
.stack h3, .detail-head h3 { margin: 0; }
.detail-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.info { min-width: 0; }
.name-line { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; }
.kind-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border: 1px solid var(--border-strong); border-radius: 999px; color: var(--text-muted); font-family: var(--font-sans); font-size: 12.5px; font-weight: 600; }
.kind-icon { flex-shrink: 0; color: var(--text-muted); }
.contact { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 6px 0 0; font-size: 14px; }
.contact a { display: inline-flex; align-items: center; gap: 5px; color: inherit; }
.notes { margin: 6px 0 0; font-size: 14px; white-space: pre-line; }
.head-actions { display: flex; gap: 6px; }
.info-form { display: flex; flex-direction: column; gap: 8px; flex: 1; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; }
.confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin: 0; }
.block { display: flex; flex-direction: column; gap: 10px; padding-top: 14px; border-top: 1px solid var(--border); }
.block h4 { margin: 0; font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--text-muted); }
.block-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }

.prices { list-style: none; margin: 0; padding: 0; }
.price { display: grid; grid-template-columns: minmax(0, 1fr) 200px auto; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.price-main { min-width: 0; }
.price-main .icon-button.tiny { width: 24px; height: 24px; margin-left: 6px; vertical-align: middle; border-color: transparent; color: var(--text-muted); }
.price-main .icon-button.tiny:hover:not(:disabled) { border-color: var(--border-strong); color: var(--text); }
.supply-link { display: flex; align-items: center; gap: 5px; max-width: 100%; margin-top: 2px; padding: 2px 0; border: none; background: none; color: var(--text-muted); font: inherit; font-size: 13px; text-align: left; cursor: pointer; }
.supply-link svg { flex-shrink: 0; }
.supply-link.on { color: var(--text); }
.supply-link:hover:not(:disabled) { text-decoration: underline; text-underline-offset: 3px; }
.supply-link:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
.price-edit { grid-column: 1 / -1; display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) minmax(0, 1fr) auto auto; gap: 6px; align-items: center; min-width: 0; }
.price-edit input { padding: 6px 9px; font-size: 14px; }
.price-field { display: flex; flex-direction: column; gap: 2px; }
.was { font-size: 12px; }
.add-price { display: grid; grid-template-columns: minmax(0, 1.4fr) minmax(0, 1fr) 120px auto; gap: 8px; padding-top: 6px; }
@media (max-width: 760px) {
  .price { grid-template-columns: 1fr auto; }
  .price-main { grid-column: 1 / -1; }
  .price-edit { grid-template-columns: 1fr 1fr; }
  .price-edit input:first-child { grid-column: 1 / -1; }
  .add-price { grid-template-columns: 1fr 1fr; }
  .add-price > :first-child { grid-column: 1 / -1; }
}

.files { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; }
.files li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--border); min-width: 0; }
.file-icon { flex-shrink: 0; color: var(--text-muted); }
.file-text { flex: 1; min-width: 0; }
.link-button { padding: 0; border: none; background: none; color: var(--text); font: inherit; font-weight: 600; text-align: left; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.link-button:disabled { opacity: 0.6; cursor: progress; }
.file-name { display: block; max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.button.disabled { opacity: 0.45; pointer-events: none; }
.button.small { min-height: 32px; padding: 4px 12px; font-size: 13px; }
.button.danger { color: var(--danger); }

select, input:not([type="checkbox"]):not([type="file"]) {
  min-width: 0;
  padding: 9px 11px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 14.5px;
}

.icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 36px;
  height: 36px;
  border: 1px solid var(--border-strong);
  border-radius: 50%;
  background: none;
  color: var(--text);
  cursor: pointer;
}
.icon-button.small { width: 30px; height: 30px; }
.icon-button.danger { color: var(--danger); }
.icon-button.accent { border-color: var(--accent); color: var(--accent); }
.icon-button:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 8%, transparent); }
.icon-button:disabled { opacity: 0.4; cursor: not-allowed; }
.icon-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

.list { gap: 8px; }
.list-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 14px;
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.list-row.on { border-color: var(--accent); }
.list-row:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.list-text { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.list-text .muted { font-size: 13px; }
</style>
