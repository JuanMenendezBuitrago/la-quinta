<template>
  <!-- Como se prepara: tiempo estimado y pasos en orden (receta de un producto o de una elaboracion) -->
  <div class="how" role="group" aria-label="Preparación">
    <div class="how-head">
      <span class="how-title">Preparación</span>
      <label class="minutes" :title="`Tiempo estimado ${per}`">
        <Clock :size="16" :stroke-width="2" aria-hidden="true" />
        <input
          :value="estimatedMinutes ?? ''"
          type="number"
          min="0.5"
          max="1440"
          step="0.5"
          inputmode="decimal"
          placeholder="—"
          :aria-label="`Tiempo estimado ${per}, en minutos`"
          @input="onMinutes(($event.target as HTMLInputElement).value)"
        />
        <span class="muted">min</span>
      </label>
    </div>

    <ol v-if="steps.length" class="steps">
      <li v-for="(_, index) in steps" :key="index" class="step">
        <span class="step-n tabular-nums" aria-hidden="true">{{ index + 1 }}</span>
        <div class="step-body">
          <textarea
            v-model="steps[index]!.text"
            rows="1"
            maxlength="500"
            :placeholder="index === 0 ? 'Primer paso (p. ej. «Moler 18 g de café»)' : 'Siguiente paso'"
            :aria-label="`Paso ${index + 1}`"
          />
          <!-- Foto del paso: toca para verla grande; la X la quita -->
          <span v-if="steps[index]!.imageUrl" class="step-photo">
            <a :href="resolveImageUrl(steps[index]!.imageUrl) ?? undefined" target="_blank" rel="noopener" :aria-label="`Ver la foto del paso ${index + 1}`">
              <img :src="resolveImageUrl(steps[index]!.imageUrl) ?? undefined" :alt="`Foto del paso ${index + 1}`" loading="lazy" />
            </a>
            <button type="button" class="photo-remove" :aria-label="`Quitar la foto del paso ${index + 1}`" title="Quitar la foto" @click="steps[index]!.imageUrl = null">
              <X :size="14" :stroke-width="2.4" aria-hidden="true" />
            </button>
          </span>
          <p v-if="photoError.index === index" class="photo-error">{{ photoError.message }}</p>
        </div>
        <span class="step-actions">
          <label
            class="icon-btn"
            :class="{ busy: uploadingIndex === index }"
            :title="steps[index]!.imageUrl ? 'Cambiar la foto' : 'Añadir una foto'"
          >
            <input
              type="file"
              accept="image/*"
              class="visually-hidden"
              :disabled="uploadingIndex !== null"
              :aria-label="`${steps[index]!.imageUrl ? 'Cambiar' : 'Añadir'} la foto del paso ${index + 1}`"
              @change="attachPhoto(index, $event)"
            />
            <LoaderCircle v-if="uploadingIndex === index" :size="16" :stroke-width="2" class="spin" aria-hidden="true" />
            <ImagePlus v-else :size="16" :stroke-width="2" aria-hidden="true" />
          </label>
          <button type="button" class="icon-btn" :disabled="index === 0" :aria-label="`Subir el paso ${index + 1}`" title="Subir" @click="move(index, -1)">
            <ArrowUp :size="16" :stroke-width="2" aria-hidden="true" />
          </button>
          <button
            type="button"
            class="icon-btn"
            :disabled="index === steps.length - 1"
            :aria-label="`Bajar el paso ${index + 1}`"
            title="Bajar"
            @click="move(index, 1)"
          >
            <ArrowDown :size="16" :stroke-width="2" aria-hidden="true" />
          </button>
          <button type="button" class="icon-btn" :aria-label="`Quitar el paso ${index + 1}`" title="Quitar" @click="steps.splice(index, 1)">
            <X :size="16" :stroke-width="2" aria-hidden="true" />
          </button>
        </span>
      </li>
    </ol>
    <button v-if="steps.length < 30" class="button secondary small add-step" type="button" @click="addStep">+ Paso</button>
  </div>
</template>

<script setup lang="ts">
import { ArrowDown, ArrowUp, Clock, ImagePlus, LoaderCircle, X } from "lucide-vue-next";
import type { RecipeStep } from "~/composables/useInventory";
import { shrinkImage } from "~/composables/useImageResize";

// per: "de una unidad" o "de una tanda", para las etiquetas.
withDefaults(defineProps<{ per?: string }>(), { per: "de una unidad" });
const steps = defineModel<RecipeStep[]>("steps", { required: true });
const estimatedMinutes = defineModel<number | null>("estimatedMinutes", { required: true });

const { resolveImageUrl } = useImageUrl();
const { uploadFile, uploadError } = useImageUpload();
const uploadingIndex = ref<number | null>(null);
const photoError = ref<{ index: number; message: string }>({ index: -1, message: "" });

// La foto se reescala en el navegador (1600 px, JPEG, sin EXIF) y se sube; queda en el paso al guardar.
async function attachPhoto(index: number, event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  const step = steps.value[index];
  if (!step) return;
  uploadingIndex.value = index;
  photoError.value = { index: -1, message: "" };
  try {
    const url = await uploadFile(await shrinkImage(file, 1600, 0.82), "paso.jpg");
    if (url) step.imageUrl = url;
    else photoError.value = { index, message: uploadError.value || "No se pudo subir la foto" };
  } catch {
    photoError.value = { index, message: "No se pudo leer la imagen" };
  } finally {
    uploadingIndex.value = null;
  }
}

function onMinutes(raw: string) {
  const n = Number(raw);
  estimatedMinutes.value = raw.trim() === "" || !Number.isFinite(n) || n <= 0 ? null : n;
}
function move(index: number, by: -1 | 1) {
  const list = steps.value;
  const [step] = list.splice(index, 1);
  list.splice(index + by, 0, step!);
}
async function addStep() {
  steps.value.push({ text: "", imageUrl: null });
  await nextTick();
  const areas = document.querySelectorAll<HTMLTextAreaElement>(".how .step textarea");
  areas[areas.length - 1]?.focus();
}
</script>

<style scoped>
.how { margin: 4px 0 0; padding: 10px 0 0; border-top: 1px dashed var(--border); display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.how-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.how-title { font-weight: 600; font-size: 14px; }
.minutes { display: inline-flex; align-items: center; gap: 6px; color: var(--text-muted); }
.minutes input {
  width: 80px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font: inherit;
  font-size: 15px;
  background: var(--bg);
  color: var(--text);
  text-align: right;
}
.steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
.step { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; gap: 8px; align-items: start; }
.step-n {
  width: 24px;
  height: 24px;
  margin-top: 8px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
  font-size: 12.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.step-body { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.step-photo { position: relative; align-self: flex-start; }
.step-photo img { display: block; height: 96px; max-width: 160px; object-fit: cover; border-radius: 8px; border: 1px solid var(--border); }
.photo-remove {
  position: absolute;
  top: -8px;
  right: -8px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid var(--border-strong);
  background: var(--bg);
  color: var(--text);
  cursor: pointer;
}
.photo-error { margin: 0; color: var(--danger); font-size: 13px; }
.icon-btn.busy { color: var(--accent); }
.icon-btn:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }
.spin { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.step textarea {
  width: 100%;
  min-height: 40px;
  padding: 9px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font: inherit;
  font-size: 15px;
  line-height: 1.4;
  background: var(--bg);
  color: inherit;
  resize: vertical;
  field-sizing: content;
}
.step-actions { display: inline-flex; gap: 2px; margin-top: 2px; }
.icon-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: 50%;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.icon-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--text) 10%, transparent); color: var(--text); }
.icon-btn:disabled { opacity: 0.3; cursor: default; }
.button.small { padding: 6px 10px; font-size: 13px; min-height: 36px; }
.add-step { align-self: flex-start; }
@media (max-width: 560px) {
  .step { grid-template-columns: 24px minmax(0, 1fr); }
  .step-actions { grid-column: 2; justify-content: flex-end; margin-top: -4px; }
}
</style>
