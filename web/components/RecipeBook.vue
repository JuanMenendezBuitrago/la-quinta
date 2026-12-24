<template>
  <!-- Recetario (barra y gestion, solo lectura): como se elabora cada producto y cada elaboracion.
       Las recetas se editan en Inventario → Recetas (gestion). -->
  <div class="recipe-book">
    <p class="muted intro">
      Cómo se prepara cada producto: ingredientes, pasos y tiempo estimado. Las elaboraciones (guacamole, almíbar…) van
      por tanda. Gestión las edita en Inventario → Recetas.
    </p>

    <input v-model="search" class="search" type="search" autocomplete="off" placeholder="Buscar receta" aria-label="Buscar receta" />

    <p v-if="loading && !groups.length" class="muted">Cargando las recetas…</p>
    <EmptyState v-else-if="!groups.length && search.trim()" :icon="SearchX" title="Ninguna receta coincide" />
    <EmptyState v-else-if="!groups.length" :icon="BookOpen" title="Todavía no hay recetas" />

    <section v-for="group in groups" :key="group.id" class="book-group">
      <h3 class="group-name">{{ group.name }} <span class="muted count">{{ group.entries.length }}</span></h3>
      <ul class="entries">
        <li v-for="entry in group.entries" :key="entry.id" class="entry" :class="{ open: openId === entry.id }">
          <button type="button" class="entry-head" :aria-expanded="openId === entry.id" @click="toggle(entry.id)">
            <span class="entry-info">
              <span class="entry-name">{{ entry.name }}</span>
              <span class="muted entry-meta">
                <template v-if="entry.summary">{{ entry.summary }}</template>
                <template v-else>Sin pasos todavía</template>
              </span>
            </span>
            <ChevronDown class="chevron" :size="20" :stroke-width="2" aria-hidden="true" />
          </button>

          <ExpandTransition>
            <div v-if="openId === entry.id" class="entry-body">
              <p v-if="entry.estimatedMinutes != null || entry.yieldText" class="facts">
                <span v-if="entry.estimatedMinutes != null" class="fact">
                  <Clock :size="16" :stroke-width="2" aria-hidden="true" />
                  {{ formatMinutes(entry.estimatedMinutes) }} {{ entry.per }}
                </span>
                <span v-if="entry.yieldText" class="fact">
                  <Scale :size="16" :stroke-width="2" aria-hidden="true" />
                  {{ entry.yieldText }}
                </span>
              </p>

              <template v-if="entry.ingredients.length">
                <h4>Ingredientes</h4>
                <ul class="ingredients">
                  <li v-for="(ing, i) in entry.ingredients" :key="i">
                    <span class="qty tabular-nums">{{ ing.qty }}</span> {{ ing.name }}
                    <span v-if="ing.onlyTakeaway" class="muted takeaway">· solo para llevar</span>
                  </li>
                </ul>
              </template>

              <template v-if="entry.steps.length">
                <h4>Pasos</h4>
                <ol class="steps">
                  <li v-for="(step, i) in entry.steps" :key="i" class="step">
                    <span class="step-n tabular-nums" aria-hidden="true">{{ i + 1 }}</span>
                    <div class="step-body">
                      <p v-if="step.text" class="step-text">{{ step.text }}</p>
                      <a
                        v-if="step.imageUrl"
                        :href="resolveImageUrl(step.imageUrl) ?? undefined"
                        target="_blank"
                        rel="noopener"
                        class="step-photo"
                        :aria-label="`Ver la foto del paso ${i + 1} en grande`"
                      >
                        <img :src="resolveImageUrl(step.imageUrl) ?? undefined" :alt="step.text || `Paso ${i + 1}`" loading="lazy" />
                      </a>
                    </div>
                  </li>
                </ol>
              </template>
              <p v-else class="muted">Todavía no tiene pasos.</p>
            </div>
          </ExpandTransition>
        </li>
      </ul>
    </section>
  </div>
</template>

<script setup lang="ts">
import ExpandTransition from "~/components/ExpandTransition.vue";
import { BookOpen, ChevronDown, Clock, Scale, SearchX } from "lucide-vue-next";
import EmptyState from "~/components/EmptyState.vue";
import {
  formatMinutes,
  formatQty,
  howToSummary,
  PREPARATIONS_QUERY,
  RECIPE_MENU_QUERY,
  RECIPES_QUERY,
  type Preparation,
  type Recipe,
  type RecipeStep,
} from "~/composables/useInventory";
import { fuzzyScore } from "~/composables/useFuzzySearch";

interface MenuCategory {
  id: string;
  name: string;
  items: { id: string; name: string; available: boolean }[];
}
interface Entry {
  id: string;
  name: string;
  summary: string;
  per: string;
  yieldText: string;
  estimatedMinutes: number | null;
  ingredients: { qty: string; name: string; onlyTakeaway: boolean }[];
  steps: RecipeStep[];
}

const options = () => ({ fetchPolicy: "cache-and-network" as const });
const { result: menuResult, loading } = useQuery<{ menu: MenuCategory[] }>(RECIPE_MENU_QUERY, null, options);
const { result: recipesResult } = useQuery<{ recipes: Recipe[] }>(RECIPES_QUERY, null, options);
const { result: prepsResult } = useQuery<{ preparations: Preparation[] }>(PREPARATIONS_QUERY, null, options);
const { resolveImageUrl } = useImageUrl();

const search = ref("");
const openId = ref("");
function toggle(id: string) {
  openId.value = openId.value === id ? "" : id;
}

// Elaboraciones primero (se preparan antes del servicio) y luego la carta, en su orden.
const allGroups = computed(() => {
  const recipeByItem = new Map((recipesResult.value?.recipes ?? []).map((r) => [r.menuItemId, r]));
  const preps = [...(prepsResult.value?.preparations ?? [])].sort((a, b) => a.supply.name.localeCompare(b.supply.name, "es"));

  const groups: { id: string; name: string; entries: Entry[] }[] = [];
  if (preps.length) {
    groups.push({
      id: "elaboraciones",
      name: "Elaboraciones",
      entries: preps.map((p) => ({
        id: `prep-${p.supply.id}`,
        name: p.supply.name,
        summary: howToSummary(p),
        per: "por tanda",
        yieldText: `Una tanda da ${formatQty(p.yieldQty, p.supply.unit)}`,
        estimatedMinutes: p.estimatedMinutes,
        ingredients: p.lines.map((l) => ({ qty: formatQty(l.qty, l.supply.unit), name: l.supply.name, onlyTakeaway: false })),
        steps: p.steps,
      })),
    });
  }
  for (const cat of menuResult.value?.menu ?? []) {
    const entries: Entry[] = [];
    for (const item of cat.items) {
      const r = recipeByItem.get(item.id);
      if (!r || (!r.lines.length && !r.steps.length)) continue;
      entries.push({
        id: item.id,
        name: item.name,
        summary: howToSummary(r),
        per: "por unidad",
        yieldText: "",
        estimatedMinutes: r.estimatedMinutes,
        ingredients: r.lines.map((l) => ({ qty: formatQty(l.qty, l.supply.unit), name: l.supply.name, onlyTakeaway: l.onlyTakeaway })),
        steps: r.steps,
      });
    }
    if (entries.length) groups.push({ id: cat.id, name: cat.name, entries });
  }
  return groups;
});

// Sin tildes, palabras en cualquier orden y con alguna errata (ver useFuzzySearch).
const groups = computed(() => {
  const q = search.value.trim();
  if (!q) return allGroups.value;
  return allGroups.value
    .map((g) => ({ ...g, entries: g.entries.filter((e) => fuzzyScore(q, e.name) !== null) }))
    .filter((g) => g.entries.length);
});
</script>

<style scoped>
.recipe-book { display: flex; flex-direction: column; gap: 14px; max-width: var(--staff-list-max, 760px); }
.intro { font-size: 14px; margin: 0; }
.search {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}
.book-group { display: flex; flex-direction: column; }
.group-name {
  margin: 0;
  padding: 8px 2px;
  font-size: 12.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--border);
}
.count { font-weight: 600; letter-spacing: 0; }
.entries { list-style: none; margin: 0; padding: 0; }
/* Con todo el ancho (menu lateral): dos columnas de recetas; la abierta ocupa las dos (tambien mientras se recoge) */
@media (min-width: 900px) and (orientation: landscape) {
  body:has(.staff-sidebar) .entries { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 28px; align-items: start; }
  body:has(.staff-sidebar) .entry:has(> .entry-body) { grid-column: 1 / -1; }
}
.entry { border-bottom: 1px solid var(--border); }
.entry-head {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 8px;
  border: none;
  border-radius: 8px;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.entry-head:hover { background: color-mix(in srgb, var(--accent) 8%, transparent); }
.entry-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.entry-info { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.entry-name { font-weight: 600; overflow-wrap: anywhere; }
.entry-meta { font-size: 13px; }
.chevron { flex-shrink: 0; color: var(--text-muted); transition: transform 0.2s ease; }
.entry.open .chevron { transform: rotate(180deg); }

.entry-body { padding: 0 8px 14px; display: flex; flex-direction: column; gap: 8px; }
.entry-body h4 { margin: 6px 0 0; font-size: 13px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; color: var(--text-muted); }
.facts { display: flex; flex-wrap: wrap; gap: 6px 16px; margin: 0; }
.fact { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; }
.fact svg { color: var(--accent); }
.ingredients { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 3px; }
.qty { font-weight: 600; }
.takeaway { font-size: 13px; }
.steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.step { display: grid; grid-template-columns: 26px minmax(0, 1fr); gap: 10px; align-items: start; }
.step-n {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.step-body { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.step-text { margin: 2px 0 0; line-height: 1.45; white-space: pre-line; overflow-wrap: anywhere; }
.step-photo { align-self: flex-start; max-width: 100%; }
.step-photo img { display: block; max-width: min(100%, 420px); max-height: 300px; object-fit: cover; border-radius: 10px; border: 1px solid var(--border); }
</style>
