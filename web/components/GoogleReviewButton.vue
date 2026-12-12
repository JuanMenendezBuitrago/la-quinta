<template>
  <!-- Solo con el enlace configurado (Configuración > Local). Se ofrece a toda opinión, sea cual
       sea la puntuación: Google prohíbe pedir la reseña solo a quien está contento. -->
  <div v-if="url" class="google-review">
    <a :href="url" target="_blank" rel="noopener" class="google-link" @click="copyComment">
      <ExternalLink :size="14" :stroke-width="1.8" aria-hidden="true" />
      Déjala también en Google
    </a>
    <span v-if="copied" class="muted" role="status">Hemos copiado tu comentario: pégalo en Google.</span>
  </div>
</template>

<script setup lang="ts">
import { ExternalLink } from "lucide-vue-next";
import { useGoogleReviewUrl } from "~/composables/useSiteSettings";

// El comentario de la opinión, para pegarlo en Google sin volver a escribirlo.
const props = defineProps<{ comment?: string | null }>();

const url = useGoogleReviewUrl();
const copied = ref(false);

async function copyComment() {
  const text = props.comment?.trim();
  if (!text || !navigator.clipboard) return;
  try {
    await navigator.clipboard.writeText(text);
    copied.value = true;
  } catch {
    // Sin permiso para el portapapeles: Google se abre igual.
  }
}
</script>

<style scoped>
.google-review { display: flex; flex-direction: column; gap: 2px; align-items: flex-start; font-size: 14px; }
/* Como los enlaces de la cuenta ("Valóralo", "Envíanos una foto"). */
.google-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 2px;
}
</style>
