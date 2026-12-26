import { setResponseHeaders } from "h3";

/**
 * Sitemap para buscadores (enlazado en robots.txt). La portada lleva la fecha del ultimo cambio de la
 * carta y las fotos de los productos, sacadas de la API. Sin priority ni changefreq: Google los ignora.
 */

/** Paginas fijas, con el dia de su ultimo cambio de contenido: actualizarlo al cambiar el texto. */
const PAGES = [
  { path: "/visitanos", lastmod: "2026-12-26" },
  { path: "/ganar", lastmod: "2026-12-26" },
  { path: "/canjear", lastmod: "2026-12-26" },
  { path: "/privacidad", lastmod: "2026-12-26" },
];

const QUERY = `{ menuUpdatedAt menu { items { imageUrl extraImageUrls } } }`;

interface MenuData {
  menuUpdatedAt: string | null;
  menu: { items: { imageUrl: string | null; extraImageUrls: string[] }[] }[];
}

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

async function readMenu(): Promise<MenuData | null> {
  try {
    const url = `${process.env.API_INTERNAL_URL || "http://api:4000"}/graphql`;
    const res = await $fetch<{ data?: MenuData | null }>(url, { method: "POST", body: { query: QUERY }, timeout: 5000, retry: 0 });
    return res.data ?? null;
  } catch (err) {
    // Sin la API, el sitemap sale igual, sin fecha ni fotos: mejor que un error.
    console.warn("[sitemap] no se pudo leer la carta:", err instanceof Error ? err.message : err);
    return null;
  }
}

export default defineEventHandler(async (event) => {
  const base = String(useRuntimeConfig(event).public.siteUrl).replace(/\/+$/, "");
  const data = await readMenu();
  const photos = (data?.menu ?? []).flatMap((c) => c.items.flatMap((i) => [i.imageUrl, ...i.extraImageUrls]));
  const images = [...new Set(photos.filter((u): u is string => !!u).map((u) => (/^https?:\/\//i.test(u) ? u : `${base}${u}`)))];

  const entries = [{ path: "/", lastmod: data?.menuUpdatedAt ?? null, images }, ...PAGES.map((p) => ({ ...p, images: [] as string[] }))];
  const urls = entries.map((e) =>
    [
      "  <url>",
      `    <loc>${escapeXml(base + e.path)}</loc>`,
      ...(e.lastmod ? [`    <lastmod>${escapeXml(e.lastmod)}</lastmod>`] : []),
      // Google admite hasta 1000 imagenes por pagina.
      ...e.images.slice(0, 1000).map((u) => `    <image:image><image:loc>${escapeXml(u)}</image:loc></image:image>`),
      "  </url>",
    ].join("\n")
  );

  setResponseHeaders(event, {
    "content-type": "application/xml; charset=utf-8",
    "cache-control": data ? "public, max-age=3600" : "no-store",
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`;
});
