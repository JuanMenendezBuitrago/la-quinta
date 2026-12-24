<template>
  <!-- Celular, al marcar en «Tomar pedido» un producto con personalizaciones: panel que sube desde
       abajo con sus opciones (las de por defecto ya elegidas) y "Añadir". Se abre con open(producto)
       y emite add(producto, opciones). Las personalizaciones se pueden seguir cambiando en el ticket. -->
  <dialog
    ref="dialog"
    class="options-sheet"
    tabindex="-1"
    autofocus
    :class="{ dragging: dragStartY !== null }"
    :style="dragY ? { transform: `translateY(${dragY}px)` } : undefined"
    :aria-labelledby="`${uid}-title`"
    @click.self="close"
    @close="onClosed"
  >
    <form v-if="item" class="sheet-body" @submit.prevent="confirm">
      <!-- Asa: arrastrandola hacia abajo se cierra el panel -->
      <div
        class="sheet-grab"
        @pointerdown="onDragStart"
        @pointermove="onDragMove"
        @pointerup="onDragEnd"
        @pointercancel="onDragEnd"
      >
        <div class="sheet-handle" aria-hidden="true" />
        <div class="sheet-head">
          <h2 :id="`${uid}-title`">{{ item.name }}</h2>
          <button type="button" class="sheet-close" aria-label="Cerrar" @click="close">×</button>
        </div>
      </div>

      <fieldset v-for="m in groups" :key="m.group.id" class="sheet-group">
        <legend>
          {{ modifierLabel(m) }}
          <span v-if="m.group.minSelect > 0 && !selectedId(m)" class="required">Elige una</span>
        </legend>
        <div class="sheet-options" role="radiogroup" :aria-label="modifierLabel(m)">
          <button
            v-for="choice in choicesOf(m)"
            :key="choice.id"
            type="button"
            role="radio"
            class="sheet-option"
            :class="{ selected: selectedId(m) === choice.id }"
            :aria-checked="selectedId(m) === choice.id"
            @click="choose(m, choice.id)"
          >
            <span class="sheet-option-name">{{ choice.name }}</span>
            <span v-if="choice.extra" class="muted">{{ choice.extra }}</span>
            <Check v-if="selectedId(m) === choice.id" class="sheet-check" :size="20" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </div>
      </fieldset>

      <button class="button add" type="submit" :disabled="missing">
        {{ missing ? "Elige las opciones" : `Añadir · ${formatPrice(totalCents)}` }}
      </button>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { Check } from "lucide-vue-next";
import { dialogExit } from "~/composables/useDialogContent";
import type { CartLineOption } from "~/composables/useCart";
import {
  activeModifiers,
  cartOption,
  defaultCartOptions,
  missingModifiers,
  modifierLabel,
  priceNow,
  syncComboOptions,
  type MenuItem,
  type MenuItemModifier,
} from "~/composables/useMenu";

const emit = defineEmits<{ add: [item: MenuItem, options: CartLineOption[]] }>();

const uid = useId();
const dialog = ref<HTMLDialogElement | null>(null);
const item = shallowRef<MenuItem | null>(null);
const options = ref<CartLineOption[]>([]);

/** Las que se eligen aqui: de una opcion como maximo, como en el ticket (LineOptionsPicker). */
function singleChoiceGroups(target: MenuItem, chosen: CartLineOption[]) {
  return activeModifiers(target.modifiers, chosen).filter((m) => m.group.maxSelect === 1);
}
const groups = computed(() => (item.value ? singleChoiceGroups(item.value, options.value) : []));
const missing = computed(() => !!item.value && missingModifiers(item.value.modifiers, options.value).length > 0);
const totalCents = computed(() =>
  item.value ? priceNow(item.value) + options.value.reduce((sum, o) => sum + (o.priceDeltaCents ?? 0), 0) : 0
);

function selectedId(m: MenuItemModifier) {
  return options.value.find((o) => o.groupId === m.group.id)?.id ?? "";
}
/** Las mismas opciones que el desplegable del ticket, con "Ninguna" en las opcionales. */
function choicesOf(m: MenuItemModifier) {
  const list: { id: string; name: string; extra: string }[] = [];
  if (m.group.minSelect === 0) list.push({ id: "", name: "Ninguna", extra: m.defaultOptionId ? "" : "normal" });
  for (const o of m.group.options) {
    const extra = [o.id === m.defaultOptionId ? "normal" : "", o.priceDeltaCents ? `+${formatPrice(o.priceDeltaCents)}` : ""]
      .filter(Boolean)
      .join(" · ");
    list.push({ id: o.id, name: o.name, extra });
  }
  return list;
}
function choose(m: MenuItemModifier, optionId: string) {
  if (!item.value) return;
  const others = options.value.filter((o) => o.groupId !== m.group.id);
  const option = optionId ? cartOption(m, optionId) : null;
  options.value = syncComboOptions(item.value.modifiers, options.value, option ? [...others, option] : others);
}

/** ¿Tiene algo que elegir? Si no, quien lo usa añade el producto directamente. */
function hasChoices(target: MenuItem) {
  return singleChoiceGroups(target, defaultCartOptions(target)).length > 0;
}
function open(target: MenuItem) {
  item.value = target;
  options.value = defaultCartOptions(target);
  dialog.value?.showModal();
}
function close() {
  dialog.value?.close();
}
async function onClosed() {
  await dialogExit(dialog.value);
  if (dialog.value?.open) return; // abierto otra vez mientras se iba
  item.value = null;
  dragY.value = 0;
  dragStartY.value = null;
}

// --- Arrastrar hacia abajo para cerrar ---
const dragY = ref(0);
const dragStartY = ref<number | null>(null);
let dragStartTime = 0;

function onDragStart(event: PointerEvent) {
  if ((event.target as HTMLElement).closest("button")) return; // la × cierra con su clic
  dragStartY.value = event.clientY;
  dragStartTime = event.timeStamp;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
}
function onDragMove(event: PointerEvent) {
  if (dragStartY.value === null) return;
  dragY.value = Math.max(0, event.clientY - dragStartY.value); // hacia arriba no se mueve
}
function onDragEnd(event: PointerEvent) {
  if (dragStartY.value === null) return;
  const distance = dragY.value;
  const speed = distance / Math.max(event.timeStamp - dragStartTime, 1); // px/ms
  const height = dialog.value?.offsetHeight ?? 400;
  dragStartY.value = null;
  // Se cierra si se baja una cuarta parte o con un gesto rapido; si no, vuelve a su sitio.
  if (distance > Math.min(120, height / 4) || (distance > 30 && speed > 0.5)) {
    dragY.value = height;
    setTimeout(close, 180);
  } else {
    dragY.value = 0;
  }
}
function confirm() {
  if (!item.value || missing.value) return;
  emit("add", item.value, options.value);
  close();
}

defineExpose({ open, close, hasChoices });

function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
.options-sheet {
  /* Pegado abajo, a todo el ancho: posicion explicita, sin depender de los margenes del navegador */
  position: fixed;
  inset: auto 0 0 0;
  margin: 0;
  width: 100%;
  max-width: none;
  height: auto;
  max-height: 85dvh;
  overflow-y: auto;
  overscroll-behavior: contain;
  box-sizing: border-box;
  padding: 0;
  border: none;
  border-top: 1px solid var(--field-border);
  border-radius: 16px 16px 0 0;
  background: var(--surface);
  color: var(--text);
}
.options-sheet::backdrop { background: rgba(0, 0, 0, 0.5); }
/* Sube desde abajo y se va por donde vino (la transicion, en assets/main.css) */
.options-sheet { --dialog-hidden: translateY(100%); --dialog-hidden-opacity: 1; }
.sheet-body { display: flex; flex-direction: column; gap: 12px; padding: 8px 16px calc(16px + env(safe-area-inset-bottom)); }
.options-sheet.dragging { transition: none; }
/* Al abrirse, el foco va al propio panel (autofocus): sin el anillo azul que el movil pinta
   alrededor, ni sobre la primera opcion. Con teclado, las opciones si lo muestran. */
.options-sheet:focus, .options-sheet:focus-visible { outline: none; }
.options-sheet button { -webkit-tap-highlight-color: transparent; }
.sheet-option:focus-visible, .sheet-close:focus-visible, .add:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
/* Zona del asa: arrastrable con el dedo (sin que el navegador lo tome por scroll) */
.sheet-grab { display: flex; flex-direction: column; gap: 8px; margin: -8px -16px 0; padding: 8px 16px 0; touch-action: none; cursor: grab; }
.sheet-handle { width: 40px; height: 5px; margin: 4px auto 0; border-radius: 3px; background: var(--field-border); }
.sheet-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.sheet-head h2 { margin: 0; font-size: 20px; overflow-wrap: anywhere; }
.sheet-close {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}
.sheet-group { border: none; margin: 0; padding: 0; min-width: 0; }
.sheet-group legend { padding: 0; margin-bottom: 6px; font-size: 14px; color: var(--text-muted); overflow-wrap: anywhere; }
.required { margin-left: 6px; color: var(--danger); font-weight: 700; }
.sheet-options { display: flex; flex-direction: column; gap: 6px; }
.sheet-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 48px;
  padding: 10px 14px;
  border: 1px solid var(--border-strong);
  border-radius: 10px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 15px;
  text-align: left;
  cursor: pointer;
}
.sheet-option-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sheet-option.selected { border: 2px solid var(--accent); font-weight: 700; }
.sheet-check { color: var(--accent); flex-shrink: 0; }
.add { min-height: 48px; margin-top: 4px; }
</style>
