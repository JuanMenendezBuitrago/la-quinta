<template>
  <!-- Celular: las opciones de cualquier <select> de la web salen en un panel desde abajo en vez del
       desplegable del navegador. Uno solo para toda la app (app.vue): el <select> sigue siendo el que
       guarda el valor y avisa del cambio, asi que las pantallas no tienen que hacer nada. -->
  <BottomSheet ref="sheet" :title="title" @closed="onClosed">
    <div role="radiogroup" :aria-label="title">
      <template v-for="(group, g) in groups" :key="g">
        <p v-if="group.label" class="muted group-label">{{ group.label }}</p>
        <div class="sheet-options">
          <button
            v-for="(option, i) in group.options"
            :key="i"
            type="button"
            role="radio"
            class="sheet-option"
            :class="{ selected: option.selected }"
            :aria-checked="option.selected"
            @click="choose(option.el)"
          >
            <span class="sheet-option-name">{{ option.name }}</span>
            <Check v-if="option.selected" class="sheet-check" :size="20" :stroke-width="2.2" aria-hidden="true" />
          </button>
        </div>
      </template>
    </div>
  </BottomSheet>
</template>

<script setup lang="ts">
import { Check } from "lucide-vue-next";
import BottomSheet from "~/components/BottomSheet.vue";

interface SheetOption { el: HTMLOptionElement; name: string; selected: boolean }
interface SheetGroup { label: string; options: SheetOption[] }

const PHONE_QUERY = "(max-width: 760px)";
const TAP_SLOP = 10; // px: mas que esto es desplazar la pagina, no tocar

const sheet = ref<InstanceType<typeof BottomSheet> | null>(null);
const title = ref("");
const groups = shallowRef<SheetGroup[]>([]);
let current: HTMLSelectElement | null = null;

const clean = (text: string | null | undefined) => text?.replace(/\s+/g, " ").trim() ?? "";

/** Que se elige: su aria-label, el texto de su etiqueta (lo que va antes del campo) o su opcion vacia. */
function titleOf(select: HTMLSelectElement) {
  const own = clean(select.getAttribute("aria-label"));
  if (own) return own;
  const label = select.labels?.[0];
  let text = "";
  for (const node of label?.childNodes ?? []) {
    if (node.contains(select)) break;
    if (node.nodeType !== Node.COMMENT_NODE) text += ` ${node.textContent ?? ""}`;
  }
  return clean(text) || clean([...select.options].find((o) => !o.value)?.text) || "Elige una opción";
}

/** Las opciones en sus grupos. Las desactivadas («Elige…») solo son el texto del campo vacio. */
function readGroups(select: HTMLSelectElement) {
  const list: SheetGroup[] = [];
  let parent: Element | null = null;
  for (const el of select.options) {
    if (el.disabled || el.hidden) continue;
    if (!list.length || el.parentElement !== parent) {
      parent = el.parentElement;
      list.push({ label: parent instanceof HTMLOptGroupElement ? parent.label : "", options: [] });
    }
    list[list.length - 1].options.push({ el, name: clean(el.text), selected: el.selected });
  }
  return list;
}

async function openFor(select: HTMLSelectElement) {
  const found = readGroups(select);
  if (!found.length) return;
  current = select;
  title.value = titleOf(select);
  groups.value = found;
  // Si se estaba escribiendo, fuera el teclado (y que no vuelva a salir al cerrar)
  (document.activeElement as HTMLElement | null)?.blur?.();
  await nextTick();
  sheet.value?.open();
  // La elegida, a la vista en las listas largas
  const chosen = document.querySelector<HTMLElement>(".bottom-sheet[open] .sheet-option.selected");
  const box = chosen?.closest<HTMLElement>(".bottom-sheet");
  if (chosen && box) box.scrollTop = chosen.offsetTop - box.clientHeight / 2;
}

function choose(option: HTMLOptionElement) {
  const select = current;
  // Primero se cierra: el cambio puede abrir otro modal (p. ej. «Nueva elaboracion»)
  sheet.value?.close();
  // La lista pudo refrescarse con el panel abierto y esa opcion ya no estar
  if (!select?.isConnected || !select.contains(option) || option.selected) return;
  option.selected = true;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}
function onClosed() {
  current = null;
  groups.value = [];
}

// --- Tocar un <select>: se anula el desplegable del navegador y se abre el panel ---
function selectAt(target: EventTarget | null) {
  const select = (target as Element | null)?.closest?.("select");
  if (!select || select.multiple || select.matches(":disabled")) return null;
  return window.matchMedia(PHONE_QUERY).matches ? select : null;
}

let touch: { x: number; y: number } | null = null;
function onTouchStart(event: TouchEvent) {
  const t = event.touches[0];
  touch = event.touches.length === 1 && selectAt(event.target) ? { x: t.clientX, y: t.clientY } : null;
}
function onTouchEnd(event: TouchEvent) {
  const start = touch;
  touch = null;
  const select = selectAt(event.target);
  const t = event.changedTouches[0];
  // No cancelable: el navegador ya lo ha tomado por un desplazamiento
  if (!start || !select || !event.cancelable) return;
  if (Math.hypot(t.clientX - start.x, t.clientY - start.y) > TAP_SLOP) return;
  event.preventDefault(); // tambien anula el mousedown y el click que vendrian despues
  openFor(select);
}

// Raton (ventana estrecha en el ordenador) y lectores de pantalla, que no mandan touch
let pressed: HTMLSelectElement | null = null;
function onMouseDown(event: MouseEvent) {
  pressed = event.button === 0 ? selectAt(event.target) : null;
  if (pressed) event.preventDefault();
}
function onClick(event: MouseEvent) {
  const select = selectAt(event.target);
  if (select && select === pressed) openFor(select);
  pressed = null;
  if (select) return;
  // En el texto de su etiqueta: iOS abriria el desplegable
  const label = (event.target as Element | null)?.closest?.("label");
  if (!label || (event.target as Element).closest("button, a, input, textarea")) return;
  const labelled = selectAt(label.control);
  if (!labelled) return;
  event.preventDefault();
  openFor(labelled);
}

onMounted(() => {
  document.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
  document.addEventListener("touchend", onTouchEnd, { passive: false, capture: true });
  document.addEventListener("mousedown", onMouseDown, true);
  document.addEventListener("click", onClick, true);
});
onBeforeUnmount(() => {
  document.removeEventListener("touchstart", onTouchStart, true);
  document.removeEventListener("touchend", onTouchEnd, true);
  document.removeEventListener("mousedown", onMouseDown, true);
  document.removeEventListener("click", onClick, true);
});
</script>

<style scoped>
.group-label { margin: 0 0 6px; font-size: 14px; }
.sheet-options + .group-label { margin-top: 14px; }
.sheet-options + .sheet-options { margin-top: 6px; }
</style>
