<template>
  <div class="combo">
    <!-- Campo de texto con sugerencias tolerantes (sin tildes, palabras en cualquier orden y con
         erratas: ver useFuzzySearch). No es un <datalist>: el navegador solo busca coincidencias exactas.
         El comentario va dentro de la raiz: fuera, Vue no pasaria class/atributos al componente. -->
    <input
      :id="inputId"
      :value="modelValue"
      type="text"
      :maxlength="maxlength"
      :placeholder="placeholder"
      :aria-label="ariaLabel"
      autocomplete="off"
      role="combobox"
      aria-autocomplete="list"
      :aria-controls="listId"
      :aria-expanded="showSuggestions"
      :aria-activedescendant="showSuggestions && highlighted >= 0 ? `${listId}-${highlighted}` : undefined"
      @focus="open = true"
      @input="onInput"
      @blur="open = false"
      @keydown.down.prevent="move(1)"
      @keydown.up.prevent="move(-1)"
      @keydown.enter="onEnter"
      @keydown.esc="open = false"
    />
    <ul v-if="showSuggestions" :id="listId" class="suggestions" role="listbox">
      <li
        v-for="(item, i) in suggestions"
        :id="`${listId}-${i}`"
        :key="item.id"
        role="option"
        :aria-selected="i === highlighted"
        :class="{ highlighted: i === highlighted }"
        @mousedown.prevent="pick(item)"
        @mouseenter="highlighted = i"
      >
        <span>{{ item.name }}</span>
        <span v-if="item.hint" class="muted hint" :class="{ alert: item.hintAlert }">{{ item.hint }}</span>
      </li>
    </ul>
  </div>
</template>

<script lang="ts">
// Fuera de <script setup>: Vite no admite export ahi dentro.
export interface ComboItem {
  id: string;
  name: string;
  /** Texto pequeño a la derecha (p. ej. el stock o la categoria). */
  hint?: string;
  /** El hint en rojo (bajo minimo...). */
  hintAlert?: boolean;
}
</script>

<script setup lang="ts">
import { fuzzyFilter, normalizeText } from "~/composables/useFuzzySearch";

const props = withDefaults(
  defineProps<{
    modelValue: string;
    items: ComboItem[];
    inputId?: string;
    placeholder?: string;
    ariaLabel?: string;
    maxlength?: number;
    limit?: number;
  }>(),
  { limit: 8 }
);
const emit = defineEmits<{ "update:modelValue": [value: string]; pick: [item: ComboItem] }>();

const listId = `combo-${useId()}`;
const open = ref(false);
const highlighted = ref(-1);

const suggestions = computed(() =>
  props.modelValue.trim() ? fuzzyFilter(props.items, props.modelValue, (i) => i.name, props.limit) : []
);
// Sin lista si lo escrito ya es exactamente el unico que encaja (ya elegido).
const showSuggestions = computed(
  () =>
    open.value &&
    suggestions.value.length > 0 &&
    !(suggestions.value.length === 1 && normalizeText(suggestions.value[0].name) === normalizeText(props.modelValue))
);

function onInput(event: Event) {
  emit("update:modelValue", (event.target as HTMLInputElement).value);
  open.value = true;
  highlighted.value = -1;
}
function move(step: number) {
  if (!suggestions.value.length) return;
  open.value = true;
  const n = suggestions.value.length;
  highlighted.value = (highlighted.value + step + n) % n;
}
function pick(item: ComboItem) {
  emit("update:modelValue", item.name);
  emit("pick", item);
  open.value = false;
  highlighted.value = -1;
}
// Intro con una sugerencia marcada la elige; si no, sigue su curso (p. ej. envia el formulario).
function onEnter(event: KeyboardEvent) {
  if (showSuggestions.value && highlighted.value >= 0) {
    event.preventDefault();
    pick(suggestions.value[highlighted.value]);
  }
}
</script>

<style scoped>
.combo { position: relative; min-width: 0; }
.combo input {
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
.suggestions {
  position: absolute;
  top: calc(100% + 4px);
  /* Alineado a la derecha del campo: si es estrecho (filtros del historial) crece hacia dentro, no
     fuera del recuadro. Al menos 280 px, sin pasar de la pantalla. */
  right: 0;
  width: max(100%, min(280px, calc(100vw - 32px)));
  z-index: 20;
  overflow-x: hidden;
  list-style: none;
  margin: 0;
  padding: 4px;
  max-height: 300px;
  overflow-y: auto;
  background: var(--surface);
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
}
.suggestions li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 10px;
  border-radius: 6px;
  cursor: pointer;
}
.suggestions li.highlighted { background: var(--surface-alt); }
.suggestions li > span:first-child { min-width: 0; overflow-wrap: anywhere; }
.hint { flex-shrink: 0; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; align-self: center; }
.alert { color: var(--danger); }
</style>
