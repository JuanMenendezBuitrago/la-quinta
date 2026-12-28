<template>
  <!-- Canje de sellos de un pedido: que producto sale gratis y el codigo que el cliente genera en su
       cuenta. Los descuentos van aparte (DiscountDialog); si el pedido ya tiene uno (`discount`), se
       conserva y se recalcula sobre lo que queda. Se abre con open(el canje que ya tiene, o nada);
       "Aplicar canje" emite apply({ lineIndex, code? }) y "Quitar canje" apply(null). Quien lo usa lo
       guarda y cierra con close() (o muestra el error con la prop `error`). -->
  <dialog ref="dialog" class="redeem-dialog" aria-labelledby="redeem-dialog-title" tabindex="-1" autofocus @click.self="close">
    <form class="redeem-dialog-body" @submit.prevent="apply">
      <div class="redeem-dialog-head">
        <h2 id="redeem-dialog-title">Canje de sellos</h2>
        <button type="button" class="close" aria-label="Cerrar" @click="close">×</button>
      </div>
      <p class="reward">
        <Stamp :size="20" :stroke-width="1.8" aria-hidden="true" />
        <span><template v-if="customer?.name"><strong>{{ customer.name }}</strong> tiene </template><template v-else>Tiene </template>{{ rewardLabel }} gratis.</span>
      </p>

      <fieldset class="products">
        <legend class="muted">¿Qué producto sale gratis?</legend>
        <label v-for="(line, i) in lines" :key="i" class="product" :class="{ active: lineIndex === i, disabled: !selectable(i) }">
          <input v-model="lineIndex" type="radio" name="redeem-line" :value="i" :disabled="!selectable(i)" />
          <span class="line-name">{{ line.name }}<span v-if="line.quantity > 1" class="muted"> (1 de {{ line.quantity }})</span></span>
          <span class="muted">{{ formatPrice(line.priceCents) }}</span>
        </label>
      </fieldset>

      <!-- Que lo pida el dueño de la tarjeta: el codigo temporal que genera en su cuenta (no basta con su
           codigo de cliente, que cualquiera puede saber). Solo al canjear de nuevo. -->
      <label v-if="!had" class="field">
        <span class="muted">Código de canje (el cliente lo saca en su cuenta, «Canjear en el local»)</span>
        <input
          v-model="code"
          class="redeem-code"
          type="text"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="7"
          placeholder="000000"
          @input="codeError = ''"
        />
      </label>

      <dl class="preview">
        <div><dt>Pedido</dt><dd>{{ formatPrice(grossCents) }}</dd></div>
        <div><dt>Canje de sellos</dt><dd>− {{ formatPrice(redeemCents) }}</dd></div>
        <div v-if="discountCents"><dt>Descuento</dt><dd>− {{ formatPrice(discountCents) }}</dd></div>
        <div class="final"><dt>A cobrar</dt><dd>{{ formatPrice(Math.max(baseCents - discountCents, 0)) }}</dd></div>
      </dl>

      <p v-if="shownProblem" class="muted error" role="alert">{{ shownProblem }}</p>

      <div class="actions">
        <button class="button" type="submit" :disabled="busy || checking">{{ checking ? "Comprobando…" : busy ? "Guardando…" : had ? "Guardar" : "Aplicar canje" }}</button>
        <button v-if="had" class="button secondary" type="button" :disabled="busy" @click="emit('apply', null)">Quitar canje</button>
        <button class="button secondary" type="button" :disabled="busy" @click="close">Volver</button>
      </div>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { Stamp } from "lucide-vue-next";
import { useRewardLabel, useRewardProduct } from "~/composables/useSiteSettings";
import {
  discountAmount,
  redemptionAmount,
  redemptionProblem,
  type DiscountInput,
  type DiscountLine,
  type RedemptionInput,
} from "~/composables/useStaffOrders";

// grossCents: el pedido sin canje ni descuento (productos + empaque).
const props = defineProps<{
  grossCents: number;
  lines: DiscountLine[];
  customer?: { id: string; name?: string | null } | null;
  discount?: DiscountInput | null;
  busy?: boolean;
  error?: string | null;
}>();
const emit = defineEmits<{ apply: [value: RedemptionInput | null] }>();

const CHECK_REDEEM_CODE = gql`
  mutation CheckRedeemCode($customerId: ID!, $code: String!) {
    checkRedeemCode(customerId: $customerId, code: $code)
  }
`;
const { mutate: checkRedeemCode } = useMutation(CHECK_REDEEM_CODE);

const dialog = ref<HTMLDialogElement | null>(null);
// Si ya tenia el canje, los sellos estan restados: se puede cambiar el producto sin otro codigo.
const had = ref(false);
const lineIndex = ref<number | null>(null);
const code = ref("");
const codeError = ref("");
const checking = ref(false);
// Lo que falta (producto, codigo) se avisa solo despues de intentar aplicar.
const tried = ref(false);

// Producto de la recompensa (Configuracion): solo sus lineas se pueden canjear. La linea de un canje
// que ya tenia el pedido se respeta (pudo hacerse antes de fijarlo).
const reward = useRewardProduct();
const rewardLabel = useRewardLabel();
const keptLineIndex = ref<number | null>(null);
const lineAllowed = (i: number) => !reward.value || i === keptLineIndex.value || props.lines[i]?.menuItemId === reward.value.id;
const selectable = (i: number) => lineAllowed(i) && props.lines[i].priceCents >= 1;

const cleanCode = computed(() => code.value.replace(/\D/g, ""));
const redemption = computed<RedemptionInput>(() => ({ lineIndex: lineIndex.value, ...(had.value ? {} : { code: cleanCode.value }) }));
const redeemCents = computed(() => redemptionAmount(redemption.value, props.lines));
const baseCents = computed(() => Math.max(props.grossCents - redeemCents.value, 0));
// Como en la API: un importe fijo no pasa de lo que queda tras el canje.
const discountCents = computed(() => (props.discount ? Math.min(discountAmount(props.discount, baseCents.value), baseCents.value) : 0));
const problem = computed(() => {
  const lineProblem = redemptionProblem(redemption.value, props.lines, lineAllowed, reward.value ? rewardLabel.value : null);
  if (lineProblem) return lineProblem;
  if (!had.value && cleanCode.value.length !== 6) return "Escribe el código de canje de 6 cifras que el cliente tiene en su cuenta";
  return null;
});
const shownProblem = computed(() => codeError.value || props.error || (tried.value ? problem.value : null));

function open(existing?: { lineIndex: number | null } | null) {
  had.value = !!existing;
  keptLineIndex.value = existing?.lineIndex ?? null;
  // Con un solo producto posible, ya va marcado; con varios se elige a proposito, para no regalar
  // sin querer lo que no es la recompensa.
  const options = props.lines.map((_, i) => i).filter(selectable);
  lineIndex.value = existing?.lineIndex ?? (options.length === 1 ? options[0] : null);
  code.value = "";
  codeError.value = "";
  tried.value = false;
  dialog.value?.showModal();
}
function close() {
  dialog.value?.close();
}
async function apply() {
  tried.value = true;
  if (props.busy || checking.value || problem.value) return;
  // El codigo se comprueba ya (los fallos cuentan en la API); al guardar el pedido se vuelve a mirar.
  if (!had.value && props.customer) {
    checking.value = true;
    codeError.value = "";
    try {
      await checkRedeemCode({ customerId: props.customer.id, code: cleanCode.value });
    } catch (err: any) {
      codeError.value = err?.message ?? "No se pudo comprobar el código";
      return;
    } finally {
      checking.value = false;
    }
  }
  emit("apply", redemption.value);
}

defineExpose({ open, close });

function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
.redeem-dialog {
  width: min(420px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 1px solid var(--accent);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
}
.redeem-dialog:focus { outline: none; }
.redeem-dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
.redeem-dialog-body { display: flex; flex-direction: column; gap: 14px; padding: 18px 20px 20px; }
.redeem-dialog-head { display: flex; align-items: center; justify-content: space-between; }
.redeem-dialog-head h2 { margin: 0; }
.close {
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
}
.reward { display: flex; align-items: center; gap: 10px; margin: 0; padding: 10px 14px; border-radius: 10px; background: var(--accent-soft); color: var(--on-accent-soft); }
.reward svg { flex-shrink: 0; }
.products { border: none; margin: 0; padding: 0; min-width: 0; }
.products legend { padding: 0; margin-bottom: 6px; }
.product {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.product + .product { margin-top: 6px; }
.product.active { border-color: var(--accent); }
.product.disabled { opacity: 0.45; cursor: not-allowed; }
.product input { width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
.line-name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.field { display: flex; flex-direction: column; gap: 6px; }
.redeem-code { font-size: 22px; letter-spacing: 0.3em; font-variant-numeric: tabular-nums; text-align: center; }
.preview { margin: 0; padding: 12px 14px; border-radius: 10px; background: var(--surface-alt); display: flex; flex-direction: column; gap: 4px; }
.preview div { display: flex; justify-content: space-between; gap: 12px; }
.preview dt { color: var(--text-muted); }
.preview dd { margin: 0; font-variant-numeric: tabular-nums; }
.preview .final { font-weight: 700; font-size: 18px; }
.preview .final dt { color: var(--text); }
.error { color: var(--danger); margin: 0; }
.actions { display: flex; gap: 8px; flex-wrap: wrap; }
.actions .button { min-height: 44px; }
</style>
