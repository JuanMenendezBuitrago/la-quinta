import type { Ref } from "vue";

/**
 * Los <dialog> se abren y cierran con una transicion (assets/main.css): tras close() siguen a la
 * vista un instante. Espera a que acabe; si no hay transicion (navegador antiguo, «reducir
 * movimiento»), no espera nada.
 */
export async function dialogExit(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  // Solo las del propio modal: las de dentro (p. ej. un indicador de carga) pueden no acabar nunca
  await Promise.allSettled(dialog.getAnimations().map((a) => a.finished));
}

/**
 * Abre y cierra un <dialog> segun `isOpen` y dice cuando pintar su contenido (para el v-if): desde
 * antes de abrirse hasta que ha terminado de cerrarse, para que no se vacie a la vista.
 */
export function useDialogContent(dialog: Ref<HTMLDialogElement | null>, isOpen: () => boolean, options: { focusDialog?: boolean } = {}) {
  const shown = ref(false);
  watch(isOpen, async (open) => {
    if (open) {
      shown.value = true;
      await nextTick();
      if (!isOpen() || !dialog.value || dialog.value.open) return;
      dialog.value.showModal();
      // El foco en el modal y no en su primer boton: en el movil se veria con borde
      if (options.focusDialog) dialog.value.focus();
    } else {
      if (dialog.value?.open) dialog.value.close();
      await dialogExit(dialog.value);
      if (!isOpen()) shown.value = false;
    }
  });
  return shown;
}
