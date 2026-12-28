/** Tamaño de un producto en la carta publica (gestion lo elige en Carta). */
export type TileSize = "NORMAL" | "ANCHO" | "ALTO" | "GRANDE";

/** Columnas y filas que pide cada tamaño. */
const SPANS: Record<TileSize, { w: number; h: number }> = {
  NORMAL: { w: 1, h: 1 },
  ANCHO: { w: 2, h: 1 },
  ALTO: { w: 1, h: 2 },
  GRANDE: { w: 2, h: 2 },
};

export interface BentoTile {
  col: number;
  row: number;
  w: number;
  h: number;
}

/**
 * Coloca las casillas de una categoria en una cuadricula de `cols` columnas. Cada una va en el primer
 * hueco en el que cabe, en orden (una pequeña de despues puede rellenar el hueco que deja una grande),
 * y los huecos que quedan al final los ocupa una vecina, para que el mosaico salga siempre completo.
 * Se calcula aqui, y no con grid-auto-flow: dense, porque CSS no sabe rellenar esos huecos.
 */
export function bentoLayout(sizes: TileSize[], cols: number): BentoTile[] {
  const grid: boolean[][] = [];
  const free = (row: number, col: number) => col >= 0 && col < cols && !grid[row]?.[col];
  const area = (t: BentoTile) => {
    const cells: [number, number][] = [];
    for (let r = t.row; r < t.row + t.h; r++) for (let c = t.col; c < t.col + t.w; c++) cells.push([r, c]);
    return cells;
  };
  const take = (t: BentoTile) => area(t).forEach(([r, c]) => ((grid[r] ??= [])[c] = true));

  const tiles = sizes.map((size) => {
    const span = SPANS[size] ?? SPANS.NORMAL;
    const w = Math.min(span.w, cols);
    for (let row = 0; ; row++) {
      for (let col = 0; col + w <= cols; col++) {
        const tile = { col, row, w, h: span.h };
        if (!area(tile).every(([r, c]) => free(r, c))) continue;
        take(tile);
        return tile;
      }
    }
  });

  // Huecos: crece hacia la derecha o la izquierda la casilla de al lado o, si no puede, hacia abajo la de encima.
  const rows = Math.max(0, ...tiles.map((t) => t.row + t.h));
  const grow = (tile: BentoTile, next: BentoTile) => {
    const own = new Set(area(tile).map(String));
    if (!area(next).every(([r, c]) => own.has(String([r, c])) || (r < rows && free(r, c)))) return false;
    Object.assign(tile, next);
    take(tile);
    return true;
  };
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!free(row, col)) continue;
      const covers = (t: BentoTile) => row >= t.row && row < t.row + t.h;
      tiles.some((t) => covers(t) && t.col + t.w === col && grow(t, { ...t, w: t.w + 1 })) ||
        tiles.some((t) => covers(t) && t.col === col + 1 && grow(t, { ...t, col, w: t.w + 1 })) ||
        tiles.some((t) => t.row + t.h === row && col >= t.col && col < t.col + t.w && grow(t, { ...t, h: t.h + 1 }));
    }
  }
  return tiles;
}

/** Las dos colocaciones de una casilla, para el CSS: 2 columnas en el movil y 3 desde 640px. */
export function bentoStyles(sizes: TileSize[]) {
  const wide = bentoLayout(sizes, 3);
  const position = (t: BentoTile) => `${t.row + 1} / ${t.col + 1} / span ${t.h} / span ${t.w}`;
  return bentoLayout(sizes, 2).map((narrow, i) => ({
    "--area": position(narrow),
    "--ratio": String(narrow.w / narrow.h),
    "--area-wide": position(wide[i]),
    "--ratio-wide": String(wide[i].w / wide[i].h),
  }));
}
