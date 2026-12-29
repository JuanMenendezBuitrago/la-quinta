<template>
  <!-- Tareas que dependen unas de otras, unidas por flechas de la que va antes a la que va despues.
       Si caben, los pasos van de izquierda a derecha (no crece en vertical); si no, de arriba abajo,
       y las lineas que saltan alguna ficha van por el margen izquierdo. -->
  <div ref="root" class="chain" :class="{ across }">
    <svg class="lines" aria-hidden="true">
      <defs>
        <marker v-for="kind in ['wait', 'ok']" :id="`${uid}-${kind}`" :key="kind" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
          <path d="M0 0 L8 4 L0 8 Z" :class="`head-${kind}`" />
        </marker>
      </defs>
      <path v-for="line in lines" :key="line.key" :d="line.d" class="line" :class="{ ok: line.done }" :marker-end="`url(#${uid}-${line.done ? 'ok' : 'wait'})`" />
    </svg>
    <ol class="nodes" :style="across ? { gridTemplateColumns: `repeat(${layout.steps}, minmax(0, 1fr))` } : { paddingLeft: `${gutter}px` }">
      <li
        v-for="node in layout.nodes"
        :key="node.task.id"
        :ref="(el) => setItem(node.task.id, el as HTMLElement | null)"
        :style="across ? { gridColumn: node.step + 1, gridRow: node.row + 1 } : undefined"
      >
        <slot :task="node.task" />
      </li>
    </ol>
  </div>
</template>

<script setup lang="ts">
import { chainLayout, type Task } from "~/composables/useTaskGraph";

const props = defineProps<{ tasks: Task[] }>();
const uid = useId();
const layout = computed(() => chainLayout(props.tasks));

const MIN_CARD = 250;
const GAP = 40;
const width = ref(0);
const across = computed(() => width.value >= layout.value.steps * MIN_CARD + (layout.value.steps - 1) * GAP);
/** De arriba abajo: la linea entre dos fichas que no van seguidas necesita margen a la izquierda. */
const order = computed(() => new Map(layout.value.nodes.map((n, i) => [n.task.id, i])));
const skips = (e: { from: string; to: string }) => order.value.get(e.to)! - order.value.get(e.from)! > 1;
/** Carril del margen por el que llega la linea a cada ficha: nunca dos destinos a la vez en el mismo. */
const lanes = computed(() => {
  const at = order.value;
  const byTarget = new Map<string, { start: number; end: number }>();
  for (const e of layout.value.edges.filter(skips)) {
    const start = Math.min(at.get(e.from)!, byTarget.get(e.to)?.start ?? Infinity);
    byTarget.set(e.to, { start, end: at.get(e.to)! });
  }
  const used: { start: number; end: number }[][] = [];
  const result = new Map<string, number>();
  for (const [id, span] of [...byTarget].sort((a, b) => a[1].end - a[1].start - (b[1].end - b[1].start))) {
    let lane = used.findIndex((spans) => spans.every((s) => s.end < span.start || s.start > span.end));
    if (lane < 0) lane = used.push([]) - 1;
    used[lane].push(span);
    result.set(id, lane);
  }
  return { of: result, count: used.length };
});
const LANE = 10;
const gutter = computed(() => (across.value || !lanes.value.count ? 0 : 14 + lanes.value.count * LANE));

const root = ref<HTMLElement | null>(null);
const items = new Map<string, HTMLElement>();
let observer: ResizeObserver | null = null;
function setItem(id: string, el: HTMLElement | null) {
  const old = items.get(id);
  if (old === el) return;
  if (old) observer?.unobserve(old);
  if (el) {
    items.set(id, el);
    observer?.observe(el);
  } else items.delete(id);
}

const lines = ref<{ key: string; d: string; done: boolean }[]>([]);
function draw() {
  if (!root.value) return;
  width.value = root.value.clientWidth;
  lines.value = layout.value.edges.flatMap((edge) => {
    const a = items.get(edge.from);
    const b = items.get(edge.to);
    if (!a || !b) return [];
    let d: string;
    if (across.value) {
      const [x1, y1, x2, y2] = [a.offsetLeft + a.offsetWidth, a.offsetTop + a.offsetHeight / 2, b.offsetLeft, b.offsetTop + b.offsetHeight / 2];
      const mid = (x2 - x1) / 2;
      d = `M${x1} ${y1} C${x1 + mid} ${y1} ${x2 - mid} ${y2} ${x2} ${y2}`;
    } else if (skips(edge)) {
      const lane = a.offsetLeft - 14 - lanes.value.of.get(edge.to)! * LANE;
      const [x, y1, y2] = [a.offsetLeft, a.offsetTop + a.offsetHeight / 2 + 6, b.offsetTop + b.offsetHeight / 2 - 6];
      d = `M${x} ${y1} H${lane + 8} Q${lane} ${y1} ${lane} ${y1 + 8} V${y2 - 8} Q${lane} ${y2} ${lane + 8} ${y2} H${x}`;
    } else {
      // Entre los circulos de marcar de las dos fichas
      const x = a.offsetLeft + 33;
      d = `M${x} ${a.offsetTop + a.offsetHeight} V${b.offsetTop}`;
    }
    return [{ key: `${edge.from}-${edge.to}`, d, done: edge.done }];
  });
}
onMounted(() => {
  observer = new ResizeObserver(draw);
  observer.observe(root.value!);
  items.forEach((el) => observer!.observe(el));
  draw();
});
onBeforeUnmount(() => observer?.disconnect());
watch([layout, across, gutter], draw, { flush: "post" });
</script>

<style scoped>
.chain { position: relative; min-width: 0; }
.nodes { list-style: none; margin: 0; padding: 0; display: grid; gap: 24px; }
.nodes > li { display: grid; min-width: 0; }
.across .nodes { gap: 12px 40px; align-items: center; }
.lines { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; pointer-events: none; }
/* Las fichas, por encima: una linea que salta un paso pasa por detras */
.nodes { position: relative; }
.line { fill: none; stroke: var(--text-muted); stroke-width: 2; }
.line.ok { stroke: var(--accent); }
.head-wait { fill: var(--text-muted); }
.head-ok { fill: var(--accent); }
</style>
