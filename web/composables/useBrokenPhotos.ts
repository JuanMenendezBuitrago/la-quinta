/**
 * Que fotos de la carta no cargan (para avisar en "Carta"). Cada foto se pide en el navegador, sin
 * pintarla, con un reintento como en la carta del cliente; asi salen tambien las de las categorias
 * plegadas. Devuelve los ids de los productos cuya foto falla.
 */
export function useBrokenPhotos(photos: () => { id: string; url: string | null }[]) {
  const broken = ref(new Set<string>());
  // Resultado por URL: no se vuelve a pedir la misma foto cada vez que cambia la carta.
  const checked = new Map<string, Promise<boolean>>();

  function loads(url: string, retry = true): Promise<boolean> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0);
      img.onerror = () => {
        if (!retry) return resolve(false);
        resolve(loads(`${url}${url.includes("?") ? "&" : "?"}reintento=1`, false));
      };
      img.src = url;
    });
  }

  if (import.meta.client) {
    watch(
      photos,
      async (list) => {
        const results = await Promise.all(
          list
            .filter((p) => p.url)
            .map(async (p) => {
              if (!checked.has(p.url!)) checked.set(p.url!, loads(p.url!));
              return { id: p.id, ok: await checked.get(p.url!)! };
            })
        );
        broken.value = new Set(results.filter((r) => !r.ok).map((r) => r.id));
      },
      { immediate: true }
    );
  }

  return broken;
}
