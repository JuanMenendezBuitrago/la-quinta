// Copia de web/composables/useFuzzySearch.ts (la API y la web no comparten codigo): si se cambia
// el algoritmo, cambiarlo en los dos sitios para que la web y la API encuentren lo mismo.
/**
 * Busqueda tolerante para listas cortas (insumos, productos...): sin tildes ni mayusculas, por
 * palabras en cualquier orden, y con alguna errata ("cafe gramo" encuentra "Café en grano").
 */

/** Sin tildes, en minusculas y con un solo espacio entre palabras. */
export function normalizeText(text: string) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Distancia de edicion con transposiciones ("caef" -> "cafe" es 1), cortando si pasa de max. */
function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prevPrev: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, prevPrev[j - 2] + 1);
      row.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prevPrev = prev;
    prev = row;
  }
  return prev[b.length];
}

// Erratas que se admiten segun lo larga que sea la palabra buscada.
const allowedTypos = (length: number) => (length >= 7 ? 2 : length >= 4 ? 1 : 0);

/** Lo que cuesta encajar una palabra buscada en alguna del nombre (null si no encaja en ninguna). */
function wordCost(word: string, nameWords: string[]) {
  let best: number | null = null;
  const max = allowedTypos(word.length);
  for (const nw of nameWords) {
    let cost: number | null = null;
    if (nw.startsWith(word)) cost = 0;
    else if (nw.includes(word)) cost = 0.5;
    else if (max) {
      // Contra la palabra entera y contra su comienzo (mientras se escribe: "grnao" ~ "grano").
      const d = Math.min(editDistance(word, nw, max), editDistance(word, nw.slice(0, word.length), max));
      if (d <= max) cost = 1 + d;
    }
    if (cost !== null && (best === null || cost < best)) best = cost;
  }
  return best;
}

/**
 * Puntuacion de un nombre para lo buscado: menor es mejor, null si no encaja. Cada palabra buscada
 * tiene que encajar en alguna del nombre; las que lo hacen sin erratas y al principio puntuan mejor.
 */
export function fuzzyScore(query: string, name: string) {
  const q = normalizeText(query);
  if (!q) return 0;
  const n = normalizeText(name);
  if (n === q) return -2;
  if (n.startsWith(q)) return -1;
  const nameWords = n.split(" ");
  let total = 0;
  for (const word of q.split(" ")) {
    const cost = wordCost(word, nameWords);
    if (cost === null) return null;
    total += cost;
  }
  return total;
}

/** Los elementos que encajan con lo buscado, del mejor al peor (a igualdad, por nombre). */
export function fuzzyFilter<T>(items: T[], query: string, nameOf: (item: T) => string, limit = 8) {
  return items
    .map((item) => ({ item, score: fuzzyScore(query, nameOf(item)) }))
    .filter((r): r is { item: T; score: number } => r.score !== null)
    .sort((a, b) => a.score - b.score || nameOf(a.item).localeCompare(nameOf(b.item), "es"))
    .slice(0, limit)
    .map((r) => r.item);
}
