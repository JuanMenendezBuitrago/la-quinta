<template>
  <!-- Ultima publicacion de la cuenta de Instagram del local, en la portada. La imagen es una copia
       en nuestro servidor (api: modules/instagram/latest.ts): no se carga nada de Meta. -->
  <a class="ig-post" :href="post.permalink" target="_blank" rel="noopener noreferrer">
    <span class="ig-photo">
      <img :src="resolveImageUrl(post.imageUrl) ?? ''" alt="" loading="lazy" />
      <span v-if="post.isVideo" class="ig-play"><Play :size="16" aria-hidden="true" /></span>
    </span>
    <span class="ig-body">
      <span class="ig-user">
        <img v-if="post.avatarUrl" :src="resolveImageUrl(post.avatarUrl) ?? ''" alt="" class="ig-avatar" loading="lazy" />
        <Instagram v-else :size="16" :stroke-width="1.8" aria-hidden="true" />
        <span class="ig-who">
          <span>@{{ post.username }}</span>
          <time class="ig-date" :datetime="post.publishedAt">{{ publishedLabel }}</time>
        </span>
      </span>
      <span v-if="post.caption" class="ig-caption">{{ post.caption }}</span>
      <span class="ig-link">Ver en Instagram →</span>
    </span>
  </a>
</template>

<script setup lang="ts">
import { Instagram, Play } from "lucide-vue-next";
import { useImageUrl } from "~/composables/useImageUrl";
import type { LatestInstagramPost } from "~/composables/useLatestInstagram";

const props = defineProps<{ post: LatestInstagramPost }>();
const { resolveImageUrl } = useImageUrl();
const { timeZone } = useStoreTime();

/** "22 de diciembre"; con el año si no es de este. */
const publishedLabel = computed(() => {
  const date = new Date(props.post.publishedAt);
  const year = (d: Date) => d.toLocaleDateString("es-ES", { timeZone, year: "numeric" });
  return date.toLocaleDateString("es-ES", {
    timeZone,
    day: "numeric",
    month: "long",
    ...(year(date) === year(new Date()) ? {} : { year: "numeric" }),
  });
});
</script>

<style scoped>
.ig-post {
  display: flex;
  gap: 16px;
  align-items: center;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 14px;
  color: var(--text);
  text-decoration: none;
}
.ig-photo { position: relative; flex: 0 0 38%; max-width: 200px; aspect-ratio: 1; border-radius: 10px; overflow: hidden; background: var(--surface-alt); }
.ig-photo img { display: block; width: 100%; height: 100%; object-fit: cover; }
.ig-play {
  position: absolute; right: 8px; top: 8px; display: grid; place-items: center; width: 28px; height: 28px;
  border-radius: 50%; background: rgba(0, 0, 0, 0.6); color: #fff;
}
.ig-body { display: flex; flex-direction: column; gap: 6px; flex: 1; min-width: 0; }
.ig-user { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; overflow-wrap: anywhere; }
.ig-who { display: flex; flex-direction: column; line-height: 1.25; min-width: 0; }
.ig-date { font-size: 12.5px; font-weight: 400; color: var(--text-muted); }
.ig-avatar { flex-shrink: 0; width: 32px; height: 32px; border-radius: 50%; object-fit: cover; background: var(--surface-alt); }
.ig-caption {
  display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
  font-size: 14px; color: var(--text-muted); white-space: pre-line; overflow-wrap: anywhere;
}
.ig-link { color: var(--accent); font-size: 14px; font-weight: 600; }
</style>
