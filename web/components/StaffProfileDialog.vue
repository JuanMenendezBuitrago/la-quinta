<template>
  <!-- Mi perfil (menu de la cuenta): cualquiera del personal cambia su nombre, su avatar y su
       contraseña. El rol, si la cuenta esta activa o es compartida y el sueldo son cosa de gestion
       (en «Personal»). El foco va al propio dialogo: en el movil, si no, sale un borde azul. -->
  <dialog ref="dialog" class="profile-dialog" aria-labelledby="profile-dialog-title" tabindex="-1" autofocus @click.self="close">
    <div class="profile-body">
      <div class="profile-head">
        <h2 id="profile-dialog-title">Mi perfil</h2>
        <button type="button" class="close" aria-label="Cerrar" @click="close">×</button>
      </div>

      <!-- Fuera del formulario: AvatarPicker trae el suyo (recortar la foto), y un form dentro de
           otro no es HTML valido (el del servidor y el del navegador no casan al hidratar). Se
           guarda al elegirlo, sin esperar a «Guardar». -->
      <div class="field">
        <span class="muted">Avatar</span>
        <AvatarPicker who="staff" :avatar="staff?.avatar" :name="staff?.name" />
      </div>

      <form class="profile-form" @submit.prevent="save">

      <label class="field">
        <span class="muted">Nombre</span>
        <input v-model="name" type="text" required maxlength="120" autocomplete="name" />
      </label>

      <fieldset class="password">
        <legend>Cambiar contraseña</legend>
        <label class="field">
          <span class="muted">Contraseña actual</span>
          <PasswordInput v-model="currentPassword" :required="!!newPassword" autocomplete="current-password" />
        </label>
        <label class="field">
          <span class="muted">Contraseña nueva</span>
          <PasswordInput v-model="newPassword" minlength="8" autocomplete="new-password" />
        </label>
        <span class="muted">Deja estos campos en blanco para no cambiarla.</span>
      </fieldset>

      <p v-if="error" class="error">{{ error }}</p>
      <p v-else-if="saved" class="ok">Guardado.</p>

      <div class="form-actions">
        <button class="button" type="submit" :disabled="saving || !dirty">{{ saving ? "Guardando…" : "Guardar" }}</button>
        <button class="button secondary" type="button" :disabled="saving" @click="close">Cerrar</button>
      </div>
      </form>
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { gql } from "graphql-tag";
import { useStaffAuth } from "~/composables/useAuth";
import AvatarPicker from "~/components/AvatarPicker.vue";
import PasswordInput from "~/components/PasswordInput.vue";

const UPDATE_MY_STAFF_PROFILE = gql`
  mutation UpdateMyStaffProfile($name: String, $currentPassword: String, $newPassword: String) {
    updateMyStaffProfile(name: $name, currentPassword: $currentPassword, newPassword: $newPassword) {
      token
      staff {
        id
        name
      }
    }
  }
`;

const { staff } = useStaffAuth();
const { onLogin } = useApollo();
const { mutate } = useMutation(UPDATE_MY_STAFF_PROFILE);

const dialog = ref<HTMLDialogElement | null>(null);
const name = ref("");
const currentPassword = ref("");
const newPassword = ref("");
const saving = ref(false);
const saved = ref(false);
const error = ref("");

const dirty = computed(() => name.value.trim() !== (staff.value?.name ?? "") || !!newPassword.value);

function open() {
  name.value = staff.value?.name ?? "";
  currentPassword.value = "";
  newPassword.value = "";
  error.value = "";
  saved.value = false;
  dialog.value?.showModal();
  // autofocus no basta: el navegador lo da al primer boton (el ×) y en el movil se ve el borde azul.
  dialog.value?.focus();
}
function close() {
  dialog.value?.close();
}
defineExpose({ open });

async function save() {
  if (!dirty.value || saving.value) return;
  saving.value = true;
  error.value = "";
  saved.value = false;
  try {
    const trimmed = name.value.trim();
    const result = await mutate({
      name: trimmed !== staff.value?.name ? trimmed : undefined,
      currentPassword: newPassword.value ? currentPassword.value : undefined,
      newPassword: newPassword.value || undefined,
    });
    const payload = result?.data?.updateMyStaffProfile;
    if (!payload) throw new Error("No se pudo guardar");
    // Al cambiar la contraseña se cierran las sesiones de antes: se sigue con el token nuevo (sin
    // vaciar la cache, los datos no cambian).
    await onLogin(payload.token, undefined, true);
    if (staff.value) staff.value = { ...staff.value, name: payload.staff.name };
    currentPassword.value = "";
    newPassword.value = "";
    saved.value = true;
  } catch (err: any) {
    error.value = err?.message ?? "No se pudo guardar";
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.profile-dialog {
  width: min(440px, calc(100vw - 32px));
  max-height: calc(100dvh - 32px);
  padding: 0;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
}
.profile-dialog:focus { outline: none; }
.profile-dialog::backdrop { background: rgba(0, 0, 0, 0.35); }
.profile-body, .profile-form { display: flex; flex-direction: column; gap: 14px; }
.profile-body { padding: 18px 20px 20px; }
.profile-head { display: flex; align-items: center; justify-content: space-between; }
.profile-head h2 { margin: 0; }
.close {
  display: block;
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--text-muted);
  font-size: 26px;
  line-height: 1;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.password { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 12px 14px; border: 1px solid var(--border-strong); border-radius: 10px; }
.password legend { padding: 0 6px; font-weight: 600; }
.profile-body p { margin: 0; }
.error { color: var(--danger); }
.ok { color: var(--accent); }
.form-actions { display: flex; gap: 10px; flex-wrap: wrap; }
</style>
