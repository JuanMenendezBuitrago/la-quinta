<template>
  <!-- list: un producto por fila (tarjetas de la cola). prices: el importe de cada linea a la
       derecha, unido al producto por una linea de puntos (como en una carta) -->
  <ul v-if="list" class="muted order-items order-items--list" :class="{ 'order-items--prices': prices }">
    <li v-for="(item, i) in items" :key="i">
      <span class="item-name">{{ item.quantity }}× {{ item.name }}<template v-if="shownOptions(item).length"> ·
          <template v-for="(o, j) in shownOptions(item)" :key="j"><template v-if="j">, </template
            ><strong class="changed">{{ o.name }}</strong></template
        ></template
      ><span v-if="prices && item.offerName" class="offer" :title="item.regularPriceCents != null ? `Sin oferta: ${formatPrice(item.regularPriceCents * item.quantity)}` : undefined"> · {{ item.offerName }}</span
      ><span v-if="prices && item.priceCents != null" class="leader" aria-hidden="true"></span></span>
      <span v-if="prices && item.priceCents != null" class="price">{{ formatPrice(item.priceCents * item.quantity) }}</span>
    </li>
  </ul>
  <!-- "2× Latte, 1× Latte · Avena": solo se destacan las opciones que cambian la receta. En un
       combo se ven todas (lo que lleva cada parte), con el mismo estilo. -->
  <p v-else class="muted order-items">
    <template v-for="(item, i) in items" :key="i">
      <span v-if="i">, </span>{{ item.quantity }}× {{ item.name }}<template v-if="shownOptions(item).length"> ·
        <template v-for="(o, j) in shownOptions(item)" :key="j"><template v-if="j">, </template
          ><strong class="changed">{{ o.name }}</strong></template
      ></template>
    </template>
  </p>
</template>

<script setup lang="ts">
interface OrderItem {
  name: string;
  quantity: number;
  /** Por unidad, con los suplementos incluidos. */
  priceCents?: number;
  /** Pedido con una oferta por franja: su nombre y el precio por unidad sin ella. */
  offerName?: string | null;
  regularPriceCents?: number | null;
  options?: { name: string; isDefault: boolean }[];
  /** Combo: se muestran todas sus opciones, no solo las cambiadas (si no, no se sabe que lleva). */
  isCombo?: boolean;
}

defineProps<{ items: OrderItem[]; list?: boolean; prices?: boolean }>();

function formatPrice(cents: number) {
  return cents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}

function shownOptions(item: OrderItem) {
  return (item.options ?? [])
    .filter((o) => item.isCombo || !o.isDefault)
    .map((o) => ({ name: o.name }));
}
</script>

<style scoped>
.changed { color: var(--accent); }
.offer { color: var(--accent); font-size: 0.9em; }
.order-items--list { list-style: none; padding: 0; display: flex; flex-direction: column; gap: 2px; }
/* Producto ····· precio. El precio va abajo a la derecha (si el nombre ocupa dos lineas, en la
   segunda) y los puntos siguen justo al final del nombre: son texto que sale de un hueco de ancho
   cero y se corta en el borde de la columna del nombre. */
.order-items--prices li { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; column-gap: 6px; }
.order-items--prices .item-name { overflow: hidden; }
.leader { display: inline-block; width: 0; white-space: nowrap; vertical-align: baseline; }
.leader::after {
  content: "........................................................................................................................................................................................................";
  padding-left: 6px;
  letter-spacing: 2px;
  opacity: 0.45;
}
.price { white-space: nowrap; font-variant-numeric: tabular-nums; }
</style>
