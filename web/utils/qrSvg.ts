import { encode } from "uqr";
import { GOOGLE_LOGO_PATHS } from "./googleLogo";

/**
 * QR en SVG, con un logo opcional en el centro (como los grabados del local: web con el querubin,
 * Instagram y wifi). Con logo se usa la correccion de errores alta (H) y se deja un hueco del 24 %
 * del ancho, sin modulos; asi el codigo se sigue leyendo aunque el logo tape el centro.
 */
export interface QrLogo {
  /** Contenido SVG del logo dibujado en un cuadro de 100 x 100 (sin <svg>), relleno con fill="currentColor". */
  svg: string;
}

export function qrSvg(text: string, opts: { color: string; background: string; logo?: QrLogo | null }): string {
  const { data, size } = encode(text, { ecc: opts.logo ? "H" : "M", border: 2 });
  const M = 10; // unidades por modulo
  const W = size * M;
  const hole = opts.logo ? Math.round(W * 0.24) : 0;
  const h0 = (W - hole) / 2;
  let d = "";
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!data[y][x]) continue;
      const cx = x * M + M / 2;
      const cy = y * M + M / 2;
      if (hole && cx > h0 && cx < h0 + hole && cy > h0 && cy < h0 + hole) continue;
      d += `M${x * M},${y * M}h${M}v${M}h-${M}z`;
    }
  }
  const logoSize = hole * 0.82;
  const l0 = (W - logoSize) / 2;
  const logo = opts.logo
    ? `<g color="${opts.color}" fill="currentColor" transform="translate(${l0},${l0}) scale(${logoSize / 100})">${opts.logo.svg}</g>`
    : "";
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${W}" shape-rendering="crispEdges">` +
    `<rect width="${W}" height="${W}" fill="${opts.background}"/>` +
    `<path d="${d}" fill="${opts.color}"/>` +
    `<g shape-rendering="geometricPrecision">${logo}</g>` +
    `</svg>`
  );
}

/** Texto de un QR de wifi (formato estandar WIFI:…;;). Sin contraseña, red abierta. */
export function wifiQrText(ssid: string, password: string | null) {
  const esc = (v: string) => v.replace(/([\\;,:"])/g, "\\$1");
  return password ? `WIFI:T:WPA;S:${esc(ssid)};P:${esc(password)};;` : `WIFI:T:nopass;S:${esc(ssid)};;`;
}

// --- Logos, en un cuadro de 100 x 100 ---

function rrect(x: number, y: number, w: number, h: number, r: number) {
  return `M${x + r},${y}H${x + w - r}A${r},${r} 0 0 1 ${x + w},${y + r}V${y + h - r}A${r},${r} 0 0 1 ${x + w - r},${y + h}H${x + r}A${r},${r} 0 0 1 ${x},${y + h - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`;
}
function circle(cx: number, cy: number, r: number) {
  return `M${cx - r},${cy}A${r},${r} 0 1 0 ${cx + r},${cy}A${r},${r} 0 1 0 ${cx - r},${cy}Z`;
}

/** Glifo de Instagram de un color: cuadro redondeado con la camara calada. */
export const INSTAGRAM_LOGO: QrLogo = {
  svg: `<path fill-rule="evenodd" d="${[
    rrect(0, 0, 100, 100, 24),
    rrect(16.5, 16.5, 67, 67, 20.5),
    rrect(23.5, 23.5, 53, 53, 13.5),
    circle(50, 50, 18),
    circle(50, 50, 11),
    circle(67.5, 32.5, 4.5),
  ].join("")}"/>`,
};

/** La «G» de Google, en sus colores (la unica que no va en el color del QR). */
export const GOOGLE_LOGO: QrLogo = {
  svg: `<g transform="scale(${100 / 48})">${GOOGLE_LOGO_PATHS.map((p) => `<path fill="${p.fill}" d="${p.d}"/>`).join("")}</g>`,
};

/** Icono de wifi: tres arcos y un punto, como formas rellenas. */
export const WIFI_LOGO: QrLogo = (() => {
  const C = { x: 50, y: 80 };
  const a = Math.PI / 4;
  const p = (r: number, ang: number) => `${(C.x + r * Math.sin(ang)).toFixed(2)},${(C.y - r * Math.cos(ang)).toFixed(2)}`;
  const arc = (r1: number, r2: number) => `M${p(r2, -a)}A${r2},${r2} 0 0 1 ${p(r2, a)}L${p(r1, a)}A${r1},${r1} 0 0 0 ${p(r1, -a)}Z`;
  return { svg: `<path d="${[arc(17, 27), arc(36, 46), arc(55, 65), circle(C.x, C.y, 8)].join("")}"/>` };
})();

/** El querubin de los sellos (public/sellos/querubin-oscuro.svg), centrado en el cuadro y de un color. */
export function cherubLogo(source: string): QrLogo | null {
  const vb = source.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
  if (!vb) return null;
  const [w, h] = [Number(vb[1]), Number(vb[2])];
  const paths = [...source.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => `<path d="${m[1]}"/>`).join("");
  if (!paths) return null;
  const k = 105 / h; // es vertical: manda el alto
  return { svg: `<g transform="translate(${(100 - w * k) / 2},${(100 - h * k) / 2}) scale(${k})">${paths}</g>` };
}
