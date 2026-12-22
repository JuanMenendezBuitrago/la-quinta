<template>
  <!-- La «G» de Google en sus colores, para los enlaces a la reseña en Google -->
  <svg :width="size" :height="size" viewBox="0 0 48 48" role="img" aria-label="Google">
    <path v-for="p in GOOGLE_LOGO_PATHS" :key="p.fill" :fill="p.fill" :d="p.d" />
  </svg>
</template>

<script setup lang="ts">
import { GOOGLE_LOGO_PATHS } from "~/utils/googleLogo";

withDefaults(defineProps<{ size?: number }>(), { size: 24 });
</script>
