<template>
  <!-- Codigo de canje temporal: el cliente lo enseña en el local para canjear la recompensa. Sin el,
       no se puede canjear (el codigo de cliente solo sirve para sumar sellos), asi que nadie que
       sepa su codigo de cliente puede llevarse su recompensa. Caduca a los pocos minutos y vale
       una vez; ver api/src/modules/loyalty/redeemCode.ts. -->
  <div class="redeem-code-panel">
    <template v-if="current && secondsLeft > 0">
      <span class="muted">Código de canje: díselo a quien te atiende</span>
      <div class="code" aria-live="polite">{{ current.code.slice(0, 3) }} {{ current.code.slice(3) }}</div>
      <span class="muted">Caduca en {{ countdown }}</span>
    </template>
    <p v-else-if="current" class="muted">El código ha caducado.</p>
    <button class="button" type="button" :disabled="loading" @click="generate">
      {{ loading ? "Generando…" : current ? "Generar otro código" : "Canjear en el local" }}
    </button>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";

const REQUEST_REDEEM_CODE = gql`
  mutation RequestRedeemCode {
    requestRedeemCode {
      code
      expiresAt
    }
  }
`;
const { mutate } = useMutation(REQUEST_REDEEM_CODE);
const current = ref<{ code: string; expiresAt: string } | null>(null);
const loading = ref(false);
const error = ref("");
const now = ref(Date.now());
let timer: ReturnType<typeof setInterval> | null = null;

const secondsLeft = computed(() => (current.value ? Math.max(0, Math.ceil((Date.parse(current.value.expiresAt) - now.value) / 1000)) : 0));
const countdown = computed(() => `${Math.floor(secondsLeft.value / 60)}:${String(secondsLeft.value % 60).padStart(2, "0")}`);

async function generate() {
  loading.value = true;
  error.value = "";
  try {
    const result = await mutate();
    current.value = result?.data?.requestRedeemCode ?? null;
    now.value = Date.now();
    if (!timer) timer = setInterval(() => (now.value = Date.now()), 1000);
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo generar el código";
  } finally {
    loading.value = false;
  }
}

onBeforeUnmount(() => {
  if (timer) clearInterval(timer);
});
</script>

<style scoped>
.redeem-code-panel { display: flex; flex-direction: column; align-items: center; gap: 6px; text-align: center; }
.redeem-code-panel p { margin: 0; }
.code { font-size: 40px; font-weight: 700; letter-spacing: 0.12em; font-variant-numeric: tabular-nums; }
.error { color: var(--danger); }
</style>
