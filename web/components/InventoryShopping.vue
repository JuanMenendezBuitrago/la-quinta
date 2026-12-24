<template>
  <!-- Lista de la compra: lo que el personal apunta a mano, con su urgencia, aparte del stock -->
  <div class="shopping">
    <div class="intro-row">
      <p class="muted intro">Lo que haga falta comprar, esté o no bajo mínimo. Lo más urgente sale arriba.</p>
      <!-- Abre WhatsApp con la lista escrita; alli se elige a quien se envia -->
      <a
        v-if="pending.length"
        class="button secondary share"
        :href="shareUrl"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Compartir la lista por WhatsApp"
        title="Compartir la lista por WhatsApp"
      >
        <Share2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Compartir
      </a>
    </div>

    <!-- Compacto para la tablet (sin scroll): producto y urgencia en una fila, nota y boton en otra -->
    <form class="card add-form" @submit.prevent="add">
      <div class="form-row">
        <FuzzyCombobox
          v-model="name"
          class="grow"
          input-id="shopping-name"
          :items="supplyOptions"
          :maxlength="60"
          placeholder="¿Qué hay que comprar? Un insumo o lo que sea"
          aria-label="Qué hay que comprar"
        />
        <div class="urgency-picker" role="radiogroup" aria-label="Urgencia">
          <button
            v-for="u in URGENCIES"
            :key="u.id"
            type="button"
            role="radio"
            :aria-checked="urgency === u.id"
            :aria-label="u.label"
            :title="u.label"
            :class="['urgency-option', `urgency-${u.id}`, { active: urgency === u.id }]"
            @click="urgency = u.id"
          >
            <component :is="u.icon" :size="20" :stroke-width="1.8" aria-hidden="true" />
          </button>
        </div>
      </div>
      <div class="form-row">
        <input
          v-model="note"
          class="grow note-input"
          type="text"
          maxlength="120"
          placeholder="Cantidad o nota (opcional)"
          aria-label="Cantidad o nota"
          autocomplete="off"
        />
        <button class="button" type="submit" :disabled="!name.trim() || saving">
          {{ saving ? "Añadiendo…" : pendingMatch ? "Actualizar" : "Añadir" }}
        </button>
      </div>
      <p v-if="matchedSupply || pendingMatch || error" class="form-notes">
        <span v-if="matchedSupply" class="muted" :class="{ low: matchedSupply.low }">
          Stock: {{ formatQty(matchedSupply.stock, matchedSupply.unit) }}{{ matchedSupply.low ? " · bajo mínimo" : "" }}
        </span>
        <span v-if="pendingMatch" class="muted">Ya está en la lista ({{ urgencyLabel(pendingMatch.urgency) }}): se actualizará.</span>
        <span v-if="error" class="error" role="alert">{{ error }}</span>
      </p>
    </form>

    <p v-if="loading && !items.length" class="muted">Cargando la lista…</p>
    <EmptyState v-else-if="!pending.length" :icon="ShoppingCart" title="No hay nada pendiente de comprar" />

    <section v-for="group in groups" :key="group.id" class="group">
      <h3 :class="`title-${group.id}`">
        <component :is="group.icon" :size="16" :stroke-width="2" aria-hidden="true" />
        {{ group.label }} ({{ group.items.length }})
      </h3>
      <ul class="item-list">
        <li v-for="item in group.items" :key="item.id" class="item-row" :class="`row-${item.urgency}`">
          <button
            class="check"
            type="button"
            :disabled="busy.has(item.id)"
            :aria-label="`Marcar ${item.name} como comprado`"
            :aria-expanded="item.supply ? buyingId === item.id : undefined"
            title="Comprado"
            @click="startBuying(item)"
          >
            <Check :size="18" :stroke-width="2" aria-hidden="true" />
          </button>
          <div class="item-info">
            <span class="item-name">{{ item.name }}</span>
            <span v-if="item.note" class="item-note">{{ item.note }}</span>
            <span class="muted item-meta">
              <template v-if="item.supply">
                <span :class="{ low: item.supply.low }">
                  Stock: {{ formatQty(item.supply.stock, item.supply.unit) }}{{ item.supply.low ? " (bajo mínimo)" : "" }}
                </span>
                ·
              </template>
              {{ item.addedByName ? `${item.addedByName}, ` : "" }}{{ ago(item.createdAt) }}
            </span>
          </div>
          <div class="item-actions">
            <select
              :value="item.urgency"
              :disabled="busy.has(item.id)"
              :aria-label="`Urgencia de ${item.name}`"
              @change="changeUrgency(item, ($event.target as HTMLSelectElement).value as Urgency)"
            >
              <option v-for="u in URGENCIES" :key="u.id" :value="u.id">{{ u.label }}</option>
            </select>
            <button
              class="edit"
              type="button"
              :disabled="busy.has(item.id)"
              :aria-label="`Editar ${item.name}`"
              aria-haspopup="dialog"
              title="Editar"
              @click="startEdit(item)"
            >
              <Pencil :size="18" :stroke-width="1.8" aria-hidden="true" />
            </button>
            <button
              class="remove"
              type="button"
              :disabled="busy.has(item.id)"
              :aria-label="`Quitar ${item.name} de la lista`"
              title="Quitar de la lista"
              @click="remove(item)"
            >
              <X :size="18" :stroke-width="1.8" aria-hidden="true" />
            </button>
          </div>
          <!-- Insumo: cuanto se compro, para sumarlo al stock (opcional). Una linea mas, bajo la fila. -->
          <form
            v-if="item.supply && buyingId === item.id"
            class="buy-row"
            @submit.prevent="confirmBuy(item, true)"
            @keydown.esc="buyingId = null"
          >
            <QtyInput
              :key="item.id"
              v-model="buyQty"
              class="buy-qty"
              :unit="item.supply.unit"
              large-unit
              placeholder="Cantidad"
              :aria-label="`Cantidad comprada de ${item.name}`"
            />
            <button class="button" type="submit" :disabled="!buyQty || busy.has(item.id)">Sumar al stock</button>
            <button class="link-button" type="button" :disabled="busy.has(item.id)" @click="confirmBuy(item, false)">
              Solo comprado
            </button>
            <button class="remove" type="button" aria-label="Cancelar" title="Cancelar" @click="buyingId = null">
              <X :size="18" :stroke-width="1.8" aria-hidden="true" />
            </button>
          </form>
        </li>
      </ul>
    </section>

    <section v-if="bought.length" class="group bought">
      <h3>Comprado en las últimas 24 horas ({{ bought.length }})</h3>
      <p v-if="bought.some((i) => i.supply && !i.stockQty)" class="muted bought-hint">
        Lo comprado sin cantidad no suma al stock: regístralo en «Stock» o devuélvelo y vuelve a marcarlo.
      </p>
      <ul class="item-list">
        <li v-for="item in bought" :key="item.id" class="item-row">
          <span class="check done" aria-hidden="true"><Check :size="18" :stroke-width="2" /></span>
          <div class="item-info">
            <span class="item-name">{{ item.name }}</span>
            <span class="muted item-meta">
              Comprado{{ item.boughtByName ? ` por ${item.boughtByName}` : "" }} a las {{ formatTime(item.boughtAt!) }}
              <template v-if="item.stockQty && item.supply">
                · <span class="added">+{{ formatQty(item.stockQty, item.supply.unit) }} al stock</span>
              </template>
            </span>
          </div>
          <div class="item-actions">
            <button class="link-button" type="button" :disabled="busy.has(item.id)" @click="setBought(item, false)">
              Devolver a la lista
            </button>
          </div>
        </li>
      </ul>
    </section>

    <!-- Editar algo pendiente: que es, cuanto o nota, y urgencia -->
    <EditorDialog :open="editOpen" :title="`Editar · ${edit.original}`" narrow :busy="editSaving" :dirty="editDirty" @close="editOpen = false">
      <form class="edit-form" @submit.prevent="saveEdit">
        <FuzzyCombobox v-model="edit.name" :items="supplyOptions" :maxlength="60" placeholder="¿Qué hay que comprar?" aria-label="Qué hay que comprar" />
        <input v-model="edit.note" class="note-input" type="text" maxlength="120" placeholder="Cantidad o nota (opcional)" aria-label="Cantidad o nota" autocomplete="off" />
        <div class="edit-urgency" role="radiogroup" aria-label="Urgencia">
          <button
            v-for="u in URGENCIES"
            :key="u.id"
            type="button"
            role="radio"
            :aria-checked="edit.urgency === u.id"
            :class="['urgency-option', `urgency-${u.id}`, { active: edit.urgency === u.id }]"
            @click="edit.urgency = u.id"
          >
            <component :is="u.icon" :size="18" :stroke-width="1.8" aria-hidden="true" />
            {{ u.label }}
          </button>
        </div>
        <p v-if="editError" class="error" role="alert">{{ editError }}</p>
        <div class="edit-actions">
          <button class="button" type="submit" :disabled="!edit.name.trim() || editSaving">{{ editSaving ? "Guardando…" : "Guardar" }}</button>
          <button class="button secondary cancel" type="button" :disabled="editSaving" @click="editOpen = false">
            <X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar
          </button>
        </div>
      </form>
    </EditorDialog>
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Check, Clock, Flame, Hourglass, Pencil, Share2, ShoppingCart, X } from "lucide-vue-next";
import type { Component } from "vue";
import EditorDialog from "~/components/EditorDialog.vue";
import EmptyState from "~/components/EmptyState.vue";
import QtyInput from "~/components/QtyInput.vue";
import { formatQty, SUPPLIES_QUERY, type Supply } from "~/composables/useInventory";
import { useStoreTime } from "~/composables/useStoreTime";
import { normalizeText } from "~/composables/useFuzzySearch";
import FuzzyCombobox, { type ComboItem } from "~/components/FuzzyCombobox.vue";

type Urgency = "URGENTE" | "PRONTO" | "NORMAL";
interface ShoppingItem {
  id: string;
  name: string;
  urgency: Urgency;
  note: string | null;
  status: "PENDIENTE" | "COMPRADO";
  addedByName: string | null;
  createdAt: string;
  boughtAt: string | null;
  boughtByName: string | null;
  stockQty: number | null;
  supply: Pick<Supply, "id" | "name" | "stock" | "unit" | "low"> | null;
}

const URGENCIES: { id: Urgency; label: string; icon: Component }[] = [
  { id: "URGENTE", label: "Urgente", icon: Flame },
  { id: "PRONTO", label: "Pronto", icon: Clock },
  { id: "NORMAL", label: "Cuando se pueda", icon: Hourglass },
];
const urgencyLabel = (u: Urgency) => URGENCIES.find((x) => x.id === u)!.label;

const ITEM_FIELDS = `id name urgency note status addedByName createdAt boughtAt boughtByName stockQty supply { id name stock unit low }`;
const SHOPPING_LIST = gql`query ShoppingList { shoppingList { ${ITEM_FIELDS} } }`;
const ADD_ITEM = gql`
  mutation AddShoppingItem($supplyId: ID, $name: String, $urgency: ShoppingUrgency!, $note: String) {
    addShoppingItem(supplyId: $supplyId, name: $name, urgency: $urgency, note: $note) { ${ITEM_FIELDS} }
  }
`;
const UPDATE_ITEM = gql`
  mutation UpdateShoppingItem($id: ID!, $urgency: ShoppingUrgency!, $note: String, $supplyId: ID, $name: String) {
    updateShoppingItem(id: $id, urgency: $urgency, note: $note, supplyId: $supplyId, name: $name) { ${ITEM_FIELDS} }
  }
`;
const SET_BOUGHT = gql`
  mutation SetShoppingItemBought($id: ID!, $bought: Boolean!, $qty: Float) {
    setShoppingItemBought(id: $id, bought: $bought, qty: $qty) { ${ITEM_FIELDS} }
  }
`;
const REMOVE_ITEM = gql`mutation RemoveShoppingItem($id: ID!) { removeShoppingItem(id: $id) }`;

// Lo apunta cualquiera desde cualquier tablet: se refresca cada minuto (y al volver a la pestaña).
const { result, loading, refetch } = useQuery<{ shoppingList: ShoppingItem[] }>(SHOPPING_LIST, null, () => ({
  fetchPolicy: "cache-and-network",
  pollInterval: 60_000,
}));
const items = computed(() => result.value?.shoppingList ?? []);
const pending = computed(() => items.value.filter((i) => i.status === "PENDIENTE"));
const bought = computed(() => items.value.filter((i) => i.status === "COMPRADO"));
const groups = computed(() =>
  URGENCIES.map((u) => ({ ...u, items: pending.value.filter((i) => i.urgency === u.id) })).filter((g) => g.items.length)
);

// Lo pendiente como texto de WhatsApp (*negrita*), por urgencia y con la cantidad o nota.
const shareUrl = computed(() => {
  const sections = groups.value.map(
    (g) => `*${g.label}*\n${g.items.map((i) => `- ${i.name}${i.note ? `: ${i.note}` : ""}`).join("\n")}`
  );
  return `https://wa.me/?text=${encodeURIComponent(["*Lista de la compra · La Quinta*", ...sections].join("\n\n"))}`;
});

const { result: suppliesResult, refetch: refetchSupplies } = useQuery<{ supplies: Supply[] }>(SUPPLIES_QUERY, null, () => ({
  fetchPolicy: "cache-first",
}));
const activeSupplies = computed(() => (suppliesResult.value?.supplies ?? []).filter((s) => s.active));

const { formatTime } = useStoreTime();
// Reloj para el "hace 5 min" (se pone al dia cada minuto).
const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  clock = setInterval(() => (now.value = Date.now()), 60_000);
});
onBeforeUnmount(() => clearInterval(clock));
function ago(iso: string) {
  const minutes = Math.max(0, Math.round((now.value - Date.parse(iso)) / 60_000));
  if (minutes < 1) return "ahora mismo";
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? "hace 1 día" : `hace ${days} días`;
}

// --- Alta ---
const name = ref("");
const urgency = ref<Urgency>("PRONTO");
const note = ref("");
const saving = ref(false);
const error = ref("");

const key = normalizeText;
/** El insumo que se llama asi, si lo hay (si no, es texto libre). */
function supplyNamed(text: string) {
  const k = key(text);
  return k ? activeSupplies.value.find((s) => key(s.name) === k) ?? null : null;
}
const matchedSupply = computed(() => supplyNamed(name.value));
// Lo mismo que la API: un insumo por su id, el texto libre por el texto.
const pendingMatch = computed(() => {
  const k = key(name.value);
  if (!k) return null;
  const supplyId = matchedSupply.value?.id;
  return pending.value.find((i) => (supplyId ? i.supply?.id === supplyId : !i.supply && key(i.name) === k)) ?? null;
});

// Sugerencias: los insumos activos, con su stock (en rojo si esta bajo minimo).
const supplyOptions = computed<ComboItem[]>(() =>
  activeSupplies.value.map((s) => ({ id: s.id, name: s.name, hint: formatQty(s.stock, s.unit), hintAlert: s.low }))
);

const { mutate: addItem } = useMutation(ADD_ITEM);
async function add() {
  if (!name.value.trim()) return;
  saving.value = true;
  error.value = "";
  try {
    await addItem({
      supplyId: matchedSupply.value?.id ?? null,
      name: matchedSupply.value ? null : name.value.trim(),
      urgency: urgency.value,
      note: note.value.trim() || null,
    });
    name.value = "";
    note.value = "";
    urgency.value = "PRONTO";
    await refetch();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo añadir";
  } finally {
    saving.value = false;
  }
}

// --- Cambios en la lista ---
const busy = ref(new Set<string>());
async function withBusy(item: ShoppingItem, fn: () => Promise<unknown>) {
  busy.value = new Set(busy.value).add(item.id);
  error.value = "";
  try {
    await fn();
    await refetch();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo guardar";
    window.scrollTo({ top: 0, behavior: "smooth" });
  } finally {
    const next = new Set(busy.value);
    next.delete(item.id);
    busy.value = next;
  }
}

const { mutate: updateItem } = useMutation(UPDATE_ITEM);
const { mutate: setBoughtMutation } = useMutation(SET_BOUGHT);
const { mutate: removeItem } = useMutation(REMOVE_ITEM);

function changeUrgency(item: ShoppingItem, value: Urgency) {
  return withBusy(item, () => updateItem({ id: item.id, urgency: value, note: item.note }));
}

// --- Editar algo pendiente (en un modal) ---
const editOpen = ref(false);
const editSaving = ref(false);
const editError = ref("");
const edit = reactive({ id: "", original: "", name: "", note: "", urgency: "PRONTO" as Urgency });
const editKey = () => JSON.stringify([edit.name, edit.note, edit.urgency]);
const editInitial = ref("");
const editDirty = computed(() => editKey() !== editInitial.value);
function startEdit(item: ShoppingItem) {
  Object.assign(edit, { id: item.id, original: item.name, name: item.name, note: item.note ?? "", urgency: item.urgency });
  editInitial.value = editKey();
  editError.value = "";
  editOpen.value = true;
}
async function saveEdit() {
  const newName = edit.name.trim();
  if (!newName || editSaving.value) return;
  editSaving.value = true;
  editError.value = "";
  try {
    // El nombre solo si cambia: asi un insumo sigue siendo el mismo
    const supply = newName === edit.original ? null : supplyNamed(newName);
    await updateItem({
      id: edit.id,
      urgency: edit.urgency,
      note: edit.note.trim() || null,
      ...(newName === edit.original ? {} : supply ? { supplyId: supply.id } : { name: newName }),
    });
    await refetch();
    editOpen.value = false;
  } catch (err: any) {
    editError.value = err?.message ?? "No se pudo guardar";
  } finally {
    editSaving.value = false;
  }
}

// Comprar o devolver cambia el stock: tambien se refresca la lista de insumos (Stock, sugerencias).
function setBought(item: ShoppingItem, value: boolean, qty: number | null = null) {
  return withBusy(item, async () => {
    await setBoughtMutation({ id: item.id, bought: value, qty });
    if (qty || item.stockQty) await refetchSupplies();
  });
}

// --- Marcar comprado un insumo: cuanto se compro (opcional) ---
const buyingId = ref<string | null>(null);
const buyQty = ref<number | null>(null);
function startBuying(item: ShoppingItem) {
  if (!item.supply) return setBought(item, true);
  if (buyingId.value === item.id) {
    buyingId.value = null;
    return;
  }
  buyQty.value = qtyFromNote(item.note, item.supply.unit);
  buyingId.value = item.id;
  nextTick(() => document.querySelector<HTMLInputElement>(".buy-row input")?.focus());
}
async function confirmBuy(item: ShoppingItem, addToStock: boolean) {
  if (addToStock && !buyQty.value) return;
  await setBought(item, true, addToStock ? buyQty.value : null);
  if (!error.value) buyingId.value = null;
}

/**
 * Cantidad de la nota, en la unidad base del insumo, si empieza por un numero con una unidad que
 * encaja ("6 L" -> 6000 ml, "2 kg", "500 g", "12" o "12 ud" en unidades). Si no, nada.
 */
function qtyFromNote(note: string | null, unit: Supply["unit"]) {
  const m = note?.trim().match(/^(\d+(?:[.,]\d+)?)\s*(kg|kilos?|g|gr|gramos?|l|lt|litros?|ml|ud|uds|u|unidad(?:es)?)?(?![a-zñ])/i);
  if (!m) return null;
  const n = Number(m[1].replace(",", "."));
  const u = (m[2] ?? "").toLowerCase();
  const scale: Record<string, [Supply["unit"], number]> = {
    kg: ["g", 1000], kilo: ["g", 1000], kilos: ["g", 1000], g: ["g", 1], gr: ["g", 1], gramo: ["g", 1], gramos: ["g", 1],
    l: ["ml", 1000], lt: ["ml", 1000], litro: ["ml", 1000], litros: ["ml", 1000], ml: ["ml", 1],
    ud: ["ud", 1], uds: ["ud", 1], u: ["ud", 1], unidad: ["ud", 1], unidades: ["ud", 1],
  };
  // Sin unidad solo vale para lo que se cuenta por unidades ("2" de azucar no se sabe si son kg).
  const [kind, factor] = u ? scale[u] ?? [null, 0] : unit === "ud" ? ["ud", 1] : [null, 0];
  if (kind !== unit || !(n > 0)) return null;
  return Math.round(n * factor * 100) / 100;
}
function remove(item: ShoppingItem) {
  return withBusy(item, () => removeItem({ id: item.id }));
}
</script>

<style scoped>
.shopping { display: flex; flex-direction: column; gap: 16px; }
.intro-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.intro { margin: 0; min-width: 0; }
.share { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; text-decoration: none; }
.add-form { display: flex; flex-direction: column; gap: 8px; padding: 10px; }
.form-row { display: flex; gap: 8px; align-items: center; }
.grow { flex: 1; min-width: 0; }
.note-input, .item-actions select {
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  background: var(--surface);
  color: var(--text);
  font-size: 15px;
  font-family: inherit;
}
.form-row .button { flex-shrink: 0; }
.form-notes { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 0; font-size: 13px; }
.form-notes .muted { font-size: 13px; }
.low { color: var(--danger); }
.error { color: var(--danger); margin: 0; }

.urgency-picker { display: flex; gap: 4px; flex-shrink: 0; }
.urgency-option {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 1px solid var(--border-strong);
  background: transparent;
  color: var(--text-muted);
  border-radius: 8px;
  cursor: pointer;
}
.urgency-option.active { color: var(--bg); }
.urgency-URGENTE.active { background: var(--danger); border-color: var(--danger); }
.urgency-PRONTO.active { background: var(--accent); border-color: var(--accent); }
.urgency-NORMAL.active { background: var(--text-muted); border-color: var(--text-muted); }

.group h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 4px; font-size: 16px; }
.title-URGENTE { color: var(--danger); }
.item-list { list-style: none; padding: 0; margin: 0; }
.item-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: 12px;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}
.row-URGENTE { box-shadow: inset 3px 0 0 var(--danger); padding-left: 10px; }
.check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 2px solid var(--field-border);
  background: transparent;
  color: transparent;
  cursor: pointer;
}
.check:hover:not(:disabled) { border-color: var(--accent); color: var(--accent); }
.check.done { border-color: var(--accent); background: var(--accent); color: var(--bg); cursor: default; }
.item-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.item-name { font-weight: 600; overflow-wrap: anywhere; }
.item-note { font-size: 14px; overflow-wrap: anywhere; }
.item-meta { font-size: 13px; }
.item-actions { display: flex; align-items: center; gap: 6px; }
.item-actions select { width: auto; padding: 6px 8px; font-size: 14px; }
.remove, .edit {
  display: inline-flex;
  border: none;
  background: none;
  color: var(--text-muted);
  padding: 6px;
  border-radius: 6px;
  cursor: pointer;
}
.item-actions .edit, .item-actions .remove { align-items: center; justify-content: center; width: 40px; height: 40px; }
.remove:hover:not(:disabled) { color: var(--danger); }
.edit:hover:not(:disabled) { color: var(--accent); }

.edit-form { display: flex; flex-direction: column; gap: 10px; padding-bottom: 18px; }
/* Las sugerencias, dentro del formulario: flotando, el borde del modal las cortaria */
.edit-form :deep(.suggestions) { position: static; width: 100%; max-height: 200px; margin-top: 4px; box-shadow: none; }
.edit-urgency { display: flex; gap: 6px; }
.edit-urgency .urgency-option { flex: 1 1 auto; width: auto; gap: 6px; padding: 0 8px; font: inherit; font-size: 14px; }
.edit-actions { display: flex; gap: 8px; margin-top: 4px; }
.bought .item-name { text-decoration: line-through; color: var(--text-muted); }
.added { color: var(--accent-strong); }
.buy-row {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.buy-qty { flex: 0 1 220px; }
.buy-row .button { flex-shrink: 0; }
.bought-hint { margin: 0 0 6px; font-size: 13px; }
.link-button { border: none; background: none; padding: 2px 0; color: var(--accent); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }

/* Movil: urgencia y editar debajo del nombre; quitar, en la esquina */
@media (max-width: 560px) {
  .item-row { grid-template-columns: auto minmax(0, 1fr); }
  .item-actions { grid-column: 2; }
  .item-row { position: relative; }
  .item-actions .remove { position: absolute; top: 4px; right: 0; }
  .item-row:has(.item-actions .remove) .item-info { padding-right: 44px; }
}

/* Tablet (y pantallas anchas): cada cosa en su tarjeta, en cuatro columnas (dos en vertical), con la
   urgencia y los botones al pie */
.shopping { container-type: inline-size; }
@container (min-width: 640px) {
  .item-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin-top: 8px; }
  /* Al marcar un insumo como comprado su tarjeta crece: las de su fila no se estiran con ella */
  .item-list:has(.buy-row) { align-items: start; }
  .item-row {
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: 1fr auto;
    align-items: start;
    gap: 10px 12px;
    min-width: 0;
    padding: 12px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 12px;
  }
  .row-URGENTE { box-shadow: none; border-left: 3px solid var(--danger); }
  .item-actions { grid-column: 1 / -1; }
  /* Quitar, en la esquina superior derecha de la tarjeta */
  .item-row { position: relative; }
  .item-actions .remove { position: absolute; top: 4px; right: 4px; }
  .item-row:has(.item-actions .remove) .item-info { padding-right: 36px; }
  .item-actions select { flex: 1; min-width: 0; height: 40px; }
  /* Cantidad comprada y la X en una fila; los dos botones, debajo */
  .buy-qty { flex: 1 1 calc(100% - 48px); }
  .buy-row .button, .buy-row .link-button { order: 1; }
}
@container (min-width: 900px) {
  .item-list { grid-template-columns: repeat(4, minmax(0, 1fr)); }
  /* Tarjeta estrecha: los dos botones de la compra, en la misma fila */
  .buy-row .button { padding-inline: 10px; font-size: 12px; }
  .buy-row .link-button { font-size: 13px; }
}
</style>
