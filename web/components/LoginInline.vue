<template>
  <div class="login-inline">
    <template v-if="step === 'identifier'">
      <input v-model="identifier" type="email" inputmode="email" autocomplete="email" placeholder="Email" />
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
    step.value = "code";
    await nextTick();
    codeInput.value?.focus();
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo enviar el código";
  } finally {
    sending.value = false;
  }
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
.birthday { display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.birthday-label { font-size: 13px; }
.birthday-hint { font-size: 12px; line-height: 1.4; }
</style>
