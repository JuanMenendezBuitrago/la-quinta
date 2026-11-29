<template>
  <!-- Lista de la compra: lo que el personal apunta a mano, con su urgencia, aparte del stock -->
  <div class="shopping">
    <p class="muted intro">Lo que haga falta comprar, esté o no bajo mínimo. Lo más urgente sale arriba.</p>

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
            title="Comprado"
            @click="setBought(item, true)"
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
        </li>
      </ul>
    </section>

    <section v-if="bought.length" class="group bought">
      <h3>Comprado en las últimas 24 horas ({{ bought.length }})</h3>
      <p v-if="bought.some((i) => i.supply)" class="muted bought-hint">
        Lo que es del inventario no suma solo al stock: registra la entrada en «Stock».
      </p>
      <ul class="item-list">
        <li v-for="item in bought" :key="item.id" class="item-row">
          <span class="check done" aria-hidden="true"><Check :size="18" :stroke-width="2" /></span>
          <div class="item-info">
            <span class="item-name">{{ item.name }}</span>
            <span class="muted item-meta">
              Comprado{{ item.boughtByName ? ` por ${item.boughtByName}` : "" }} a las {{ formatTime(item.boughtAt!) }}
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
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Check, Clock, Flame, Hourglass, ShoppingCart, X } from "lucide-vue-next";
import type { Component } from "vue";
import EmptyState from "~/components/EmptyState.vue";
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
  supply: Pick<Supply, "id" | "name" | "stock" | "unit" | "low"> | null;
}

const URGENCIES: { id: Urgency; label: string; icon: Component }[] = [
  { id: "URGENTE", label: "Urgente", icon: Flame },
  { id: "PRONTO", label: "Pronto", icon: Clock },
  { id: "NORMAL", label: "Cuando se pueda", icon: Hourglass },
];
const urgencyLabel = (u: Urgency) => URGENCIES.find((x) => x.id === u)!.label;

const ITEM_FIELDS = `id name urgency note status addedByName createdAt boughtAt boughtByName supply { id name stock unit low }`;
const SHOPPING_LIST = gql`query ShoppingList { shoppingList { ${ITEM_FIELDS} } }`;
const ADD_ITEM = gql`
  mutation AddShoppingItem($supplyId: ID, $name: String, $urgency: ShoppingUrgency!, $note: String) {
    addShoppingItem(supplyId: $supplyId, name: $name, urgency: $urgency, note: $note) { ${ITEM_FIELDS} }
  }
`;
const UPDATE_ITEM = gql`
  mutation UpdateShoppingItem($id: ID!, $urgency: ShoppingUrgency!, $note: String) {
    updateShoppingItem(id: $id, urgency: $urgency, note: $note) { ${ITEM_FIELDS} }
  }
`;
const SET_BOUGHT = gql`
  mutation SetShoppingItemBought($id: ID!, $bought: Boolean!) {
    setShoppingItemBought(id: $id, bought: $bought) { ${ITEM_FIELDS} }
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

const { result: suppliesResult } = useQuery<{ supplies: Supply[] }>(SUPPLIES_QUERY, null, () => ({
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
const matchedSupply = computed(() => {
  const k = key(name.value);
  return k ? activeSupplies.value.find((s) => key(s.name) === k) ?? null : null;
});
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
function setBought(item: ShoppingItem, value: boolean) {
  return withBusy(item, () => setBoughtMutation({ id: item.id, bought: value }));
}
function remove(item: ShoppingItem) {
  return withBusy(item, () => removeItem({ id: item.id }));
}
</script>

<style scoped>
.shopping { display: flex; flex-direction: column; gap: 16px; }
.intro { margin: 0; }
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
.remove {
  display: inline-flex;
  border: none;
  background: none;
  color: var(--text-muted);
  padding: 6px;
  border-radius: 6px;
  cursor: pointer;
}
.remove:hover:not(:disabled) { color: var(--danger); }
.bought .item-name { text-decoration: line-through; color: var(--text-muted); }
.bought-hint { margin: 0 0 6px; font-size: 13px; }
.link-button { border: none; background: none; padding: 2px 0; color: var(--accent); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }

/* Movil: urgencia y quitar debajo del nombre */
@media (max-width: 560px) {
  .item-row { grid-template-columns: auto minmax(0, 1fr); }
  .item-actions { grid-column: 2; }
}
</style>
