<template>
  <!-- Tarjeta de sellos: un querubin por sello hasta los que hacen falta para canjear; los ganados,
       enteros, y los pendientes, tenues. La usan la cuenta del cliente y su ficha en el panel.
       Con `animated`, los ganados se van poniendo uno detras de otro (la muestra del login).
       Con `stamps` (los de la tarjeta, del mas antiguo al mas nuevo), cada sello ganado se puede
       tocar para ver que lo justifico: el producto del pedido, la foto publicada o el ajuste. -->
  <div class="stamps-card">
    <div class="stamps-grid" :class="{ animated }" role="img" :aria-label="`${balance} de ${threshold} sellos`">
      <template v-for="i in threshold" :key="i">
        <button
          v-if="stamps && i <= balance && stamps[i - 1]"
          type="button"
          class="stamp filled tappable"
          :class="{ selected: selected === i - 1, photo: stamps[i - 1].source === 'foto' }"
          :aria-label="`Sello ${i}: ${describe(stamps[i - 1])}`"
          :aria-pressed="selected === i - 1"
          @click="selected = selected === i - 1 ? null : i - 1"
        />
        <span v-else class="stamp" :class="{ filled: i <= balance }" :style="animated ? { animationDelay: `${0.4 + i * 0.18}s` } : undefined" />
      </template>
    </div>
    <p v-if="stamps && balance > 0" class="stamp-caption" role="status">
      <template v-if="selected !== null && stamps[selected]">
        <strong>Sello {{ selected + 1 }}:</strong> {{ describe(stamps[selected]) }}
      </template>
      <span v-else class="muted">Toca un sello para ver de dónde viene.</span>
    </p>
  </div>
</template>

<script lang="ts">
/** Un sello de la tarjeta y lo que lo justifico (CardStamp de la API). */
export interface CardStampView {
  source: string;
  productName: string | null;
  orderCode: string | null;
  note: string | null;
  earnedAt: string;
}
</script>

<script setup lang="ts">
const props = defineProps<{ balance: number; threshold: number; animated?: boolean; stamps?: CardStampView[] | null }>();
const selected = ref<number | null>(null);
// Si cambian los sellos (canje, ajuste), se deselecciona
watch(() => props.balance, () => (selected.value = null));

function describe(s: CardStampView) {
  const date = new Date(s.earnedAt).toLocaleDateString("es-CO", { day: "numeric", month: "short" });
  const order = s.orderCode ? ` · pedido ${s.orderCode}` : "";
  if (s.source === "foto") return `foto publicada en la carta${s.productName ? ` (${s.productName})` : ""}${order} · ${date}`;
  if (s.source === "pedido") return `${s.productName ?? "pedido"}${s.productName ? order : order.replace(" · pedido", "")} · ${date}`;
  if (s.source === "ajuste") return `ajuste del personal${s.note ? `: ${s.note}` : ""} · ${date}`;
  return `${s.note ?? "devuelto de un canje"} · ${date}`;
}
</script>

<style scoped>
.stamps-card { display: flex; flex-direction: column; align-items: center; gap: 8px; width: 100%; }
.stamps-grid { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px; max-width: 260px; }
/* Cada sello es un querubin (ver --stamp-img en main.css). */
.stamp { width: 24px; height: 34px; background: var(--stamp-img) center / contain no-repeat; opacity: 0.22; }
.stamp.filled { opacity: 1; }
button.stamp { padding: 0; border: none; border-radius: 6px; cursor: pointer; transition: transform 0.15s ease; }
button.stamp:hover { transform: scale(1.12); }
button.stamp.selected { transform: scale(1.2); outline: 2px solid var(--accent); outline-offset: 3px; }
button.stamp:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
/* Los de foto llevan un puntito para distinguirlos de un vistazo */
button.stamp.photo { position: relative; }
button.stamp.photo::after { content: ""; position: absolute; right: -3px; bottom: -3px; width: 8px; height: 8px; border-radius: 50%; background: var(--accent); }
.stamp-caption { margin: 0; max-width: 420px; min-height: 1.4em; font-size: 13.5px; text-align: center; text-wrap: balance; }

.animated .stamp.filled { animation: stamp-in 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
@keyframes stamp-in {
  from { opacity: 0.22; transform: scale(1); }
  55% { opacity: 1; transform: scale(1.35) rotate(-8deg); }
  to { opacity: 1; transform: scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .animated .stamp.filled { animation: none; }
  button.stamp { transition: none; }
}
</style>
