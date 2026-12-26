import { getRequestHost, sendRedirect } from "h3";

/** www. y sin www. servian la misma web por duplicado: todo a la direccion sin www. */
export default defineEventHandler((event) => {
  const host = getRequestHost(event);
  if (!host.startsWith("www.") || (event.method !== "GET" && event.method !== "HEAD")) return;
  // Destino fijo (la direccion de la web), no el Host que mande el cliente.
  const base = String(useRuntimeConfig(event).public.siteUrl).replace(/\/+$/, "");
  return sendRedirect(event, `${base}${event.path}`, 301);
});
