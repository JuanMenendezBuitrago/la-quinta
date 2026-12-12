export const ROUNDINGS = [1, 100, 500, 1000];

/** Precio subido un %, redondeado hacia arriba al multiplo elegido. */
export function raisePrice(cents: number, percent: number, roundTo: number) {
  if (cents <= 0) return cents;
  // El redondeo de coma flotante (2000 * 1.1 = 2200.0000000000005) no debe saltar al siguiente.
  const raw = Math.round(cents * (1 + percent / 100) * 1000) / 1000;
  return Math.max(0, Math.ceil(raw / roundTo) * roundTo);
}
