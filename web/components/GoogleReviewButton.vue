<template>
  <!-- Invitacion a dejar la reseña en Google. Solo con el enlace configurado (Configuración > Local).
       Se ofrece a toda opinion, sea cual sea la puntuacion (y tambien antes de valorar): Google
       prohibe pedir la reseña solo a quien esta contento. compact: una linea, para cada pedido. -->
  <div v-if="url" class="google-review" :class="{ compact }">
    <GoogleLogo class="google-logo" :size="compact ? 16 : 28" />
    <div class="google-body">
      <template v-if="!compact">
        <p class="google-title">¿Nos cuentas también en Google?</p>
        <p class="google-text">
          Buena o mala, tu valoración nos ayuda a mejorar y a que más gente nos conozca. Solo te lleva un minuto.
        </p>
      </template>
      <a :href="url" target="_blank" rel="noopener" class="google-link" @click="copyComment">
        {{ compact ? "Compártela también en Google" : "Escribir una reseña en Google" }}
        <ExternalLink :size="13" :stroke-width="1.8" aria-hidden="true" />
      </a>
      <span v-if="copied" class="muted copied" role="status">Hemos copiado tu comentario: pégalo en Google.</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ExternalLink } from "lucide-vue-next";
import GoogleLogo from "~/components/GoogleLogo.vue";
import { useGoogleReviewUrl } from "~/composables/useSiteSettings";

// El comentario de la opinion, para pegarlo en Google sin volver a escribirlo.
const props = defineProps<{ comment?: string | null; compact?: boolean }>();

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
.google-review {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-alt);
}
.google-logo { flex-shrink: 0; }
.google-body { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.google-title { margin: 0; font-weight: 700; font-size: 15px; }
.google-text { margin: 0 0 4px; font-size: 13.5px; line-height: 1.5; color: var(--text-muted); }
.google-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  align-self: flex-start;
  color: var(--accent);
  font-size: 14px;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.copied { font-size: 13px; }

/* Una linea con el logo pequeño, como los enlaces de cada pedido ("Valóralo", "Envíanos una foto") */
.google-review.compact {
  align-items: center;
  gap: 6px;
  padding: 2px 0;
  border: none;
  background: none;
}
.google-review.compact .google-link { font-weight: 400; }
</style>
