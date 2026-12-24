<template>
  <!-- Celular, al marcar en «Tomar pedido» un producto con personalizaciones: panel que sube desde
       abajo con sus opciones (las de por defecto ya elegidas) y "Añadir". Se abre con open(producto)
       y emite add(producto, opciones). Las personalizaciones se pueden seguir cambiando en el ticket. -->
  <BottomSheet ref="sheet" :title="item?.name ?? ''" @closed="item = null">
    <form v-if="item" class="options-form" @submit.prevent="confirm">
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
  </BottomSheet>
</template>

<script setup lang="ts">
import { Check } from "lucide-vue-next";
import BottomSheet from "~/components/BottomSheet.vue";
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

const sheet = ref<InstanceType<typeof BottomSheet> | null>(null);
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
  sheet.value?.open();
}
function close() {
  sheet.value?.close();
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

<!-- El panel y las opciones (.sheet-*), en BottomSheet -->
<style scoped>
.options-form { display: flex; flex-direction: column; gap: 12px; }
.sheet-group { border: none; margin: 0; padding: 0; min-width: 0; }
.sheet-group legend { padding: 0; margin-bottom: 6px; font-size: 14px; color: var(--text-muted); overflow-wrap: anywhere; }
.required { margin-left: 6px; color: var(--danger); font-weight: 700; }
.add { min-height: 48px; margin-top: 4px; }
</style>
