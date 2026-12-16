<template>
  <div class="login-inline">
    <template v-if="step === 'identifier'">
      <input ref="emailInput" v-model="identifier" type="email" inputmode="email" autocomplete="email" placeholder="Email" @keydown.enter="identifier && !sending && sendCode()" />
      <button class="button" style="margin-top: 8px" :disabled="!identifier || sending" @click="sendCode">
        {{ sending ? "Enviando…" : "Enviar código" }}
      </button>
    </template>

    <template v-else>
      <p class="muted">Te hemos enviado un código a {{ identifier }}.</p>
      <CodeInput ref="codeInput" v-model="code" :length="CODE_LENGTH" @submit="canVerify && verify()" />
      <input
        v-if="requirements.askName"
        v-model="name"
        type="text"
        placeholder="Tu nombre (solo la primera vez)"
        style="margin-top: 8px"
      />
      <!-- Alta: cumpleaños opcional. Despues solo lo cambia el personal (ver MyDataSection). -->
      <div v-if="requirements.askName" class="birthday">
        <span class="birthday-label">Tu cumpleaños (opcional)</span>
        <BirthdayInput v-model="birthday" label="Tu cumpleaños" />
        <span class="muted birthday-hint">Para felicitarte y tener un regalo para ti. Solo el día y el mes.</span>
      </div>
      <label v-if="requirements.askPrivacyConsent" class="consent">
        <input v-model="acceptPrivacy" type="checkbox" role="switch" />
        <span>
          Autorizo a La Quinta a tratar mis datos (nombre, email y pedidos) para gestionar
          mis pedidos y mis sellos, según la
          <!-- En pestaña nueva: el carrito vive en memoria y se perderia al navegar. -->
          <a href="/privacidad" target="_blank" rel="noopener">política de tratamiento de datos</a>.
        </span>
      </label>
      <!-- Alta: novedades opcionales, desmarcadas (la autorizacion tiene que ser expresa).
           Se puede cambiar despues en Mi cuenta. -->
      <label v-if="requirements.askName" class="consent">
        <input v-model="subscribeNewsletter" type="checkbox" role="switch" />
        <span>
          Quiero recibir por email novedades de La Quinta: ofertas, eventos y nuevos cafés
          (opcional; puedo darme de baja cuando quiera).
        </span>
      </label>
      <button
        class="button"
        style="margin-top: 8px"
        :disabled="!canVerify"
        @click="verify"
      >
        {{ verifying ? "Comprobando…" : "Confirmar" }}
      </button>
      <!-- No llega el codigo: pedir otro (la API manda uno por minuto como mucho) o corregir el email -->
      <div class="code-actions">
        <button type="button" class="link-button" :disabled="resendIn > 0 || sending" @click="resendCode">
          {{ sending ? "Reenviando…" : resendIn > 0 ? `Reenviar código (${resendIn} s)` : "Reenviar código" }}
        </button>
        <button type="button" class="link-button" :disabled="sending || verifying" @click="useOtherEmail">Usar otro correo</button>
      </div>
      <p v-if="resent" class="muted resent" role="status">Te hemos enviado un código nuevo.</p>
    </template>

    <p v-if="error" class="muted" style="color: var(--danger)">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { useAuth, type LoginRequirements } from "~/composables/useAuth";
import CodeInput from "~/components/CodeInput.vue";
import BirthdayInput from "~/components/BirthdayInput.vue";
import type { Birthday } from "~/composables/useBirthday";

const emit = defineEmits<{ (e: "logged-in"): void }>();

const { requestCode, verifyCode } = useAuth();
const step = ref<"identifier" | "code">("identifier");
const identifier = ref("");
const CODE_LENGTH = 6;
const code = ref("");
const codeInput = ref<InstanceType<typeof CodeInput> | null>(null);
const name = ref("");
const sending = ref(false);
const verifying = ref(false);
const error = ref("");
const requirements = ref<LoginRequirements>({ askName: false, askPrivacyConsent: false });
const acceptPrivacy = ref(false);
const subscribeNewsletter = ref(false);
const birthday = ref<Birthday | null>(null);
const emailInput = ref<HTMLInputElement | null>(null);

// Reenviar: la API solo manda un codigo nuevo pasado un minuto del anterior (OTP_RESEND_SECONDS);
// antes, el boton espera con la cuenta atras.
const RESEND_SECONDS = 60;
const resendIn = ref(0);
const resent = ref(false);
let resendTimer: ReturnType<typeof setInterval> | null = null;
function startResendCountdown() {
  if (resendTimer) clearInterval(resendTimer);
  const until = Date.now() + RESEND_SECONDS * 1000;
  resendIn.value = RESEND_SECONDS;
  resendTimer = setInterval(() => {
    resendIn.value = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    if (!resendIn.value && resendTimer) {
      clearInterval(resendTimer);
      resendTimer = null;
    }
  }, 1000);
}
onBeforeUnmount(() => {
  if (resendTimer) clearInterval(resendTimer);
});
const canVerify = computed(
  () => code.value.length === CODE_LENGTH && !verifying.value && (!requirements.value.askPrivacyConsent || acceptPrivacy.value)
);

async function sendCode() {
  sending.value = true;
  error.value = "";
  try {
    requirements.value = await requestCode(identifier.value);
    acceptPrivacy.value = false;
    subscribeNewsletter.value = false;
    birthday.value = null;
    code.value = "";
    resent.value = false;
    step.value = "code";
    startResendCountdown();
    await nextTick();
    codeInput.value?.focus();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo enviar el código";
  } finally {
    sending.value = false;
  }
}

/** Otro codigo al mismo email; lo ya rellenado (nombre, autorizaciones) se conserva. */
async function resendCode() {
  sending.value = true;
  error.value = "";
  resent.value = false;
  try {
    await requestCode(identifier.value);
    code.value = "";
    resent.value = true;
    startResendCountdown();
    codeInput.value?.focus();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo reenviar el código";
  } finally {
    sending.value = false;
  }
}

/** Vuelve a pedir el email (p. ej. si estaba mal escrito), con el que habia para corregirlo. */
async function useOtherEmail() {
  step.value = "identifier";
  code.value = "";
  error.value = "";
  resent.value = false;
  await nextTick();
  emailInput.value?.focus();
  emailInput.value?.select();
}

async function verify() {
  verifying.value = true;
  error.value = "";
  try {
    await verifyCode(
      identifier.value,
      code.value,
      name.value || undefined,
      acceptPrivacy.value || undefined,
      (requirements.value.askName && subscribeNewsletter.value) || undefined,
      requirements.value.askName ? birthday.value : null
    );
    emit("logged-in");
  } catch (err: any) {
    error.value = err?.message ?? "Código incorrecto";
  } finally {
    verifying.value = false;
  }
}
</script>

<style scoped>
.login-inline { display: flex; flex-direction: column; gap: 8px; max-width: 320px; }
.consent { display: flex; gap: 8px; align-items: flex-start; margin-top: 8px; font-size: 13px; line-height: 1.45; }
.consent input { margin-top: 0; flex-shrink: 0; }
.consent a { color: inherit; text-decoration: underline; }
.code-actions { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; }
.link-button { border: none; background: none; padding: 4px 0; color: var(--accent); font: inherit; font-size: 14px; text-decoration: underline; cursor: pointer; }
.link-button:disabled { color: var(--text-muted); text-decoration: none; cursor: default; }
.resent { margin: 0; font-size: 13px; }
.birthday { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.birthday-label { font-size: 13px; }
.birthday-hint { font-size: 12px; line-height: 1.4; }
</style>
