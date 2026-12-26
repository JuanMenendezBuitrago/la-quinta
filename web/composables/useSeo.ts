import { toValue, type MaybeRefOrGetter } from "vue";
import type { MenuCategory } from "./useMenu";
import type { SiteSettings } from "./useSiteSettings";

const SITE_NAME = "La Quintaesencia";
/** Paginas que no deben salir en buscadores. No bloquearlas en robots.txt: Google no leeria el noindex. */
const PRIVATE_PATHS = ["/staff", "/cuenta", "/carrito", "/baja"];

const isPrivate = (path: string) => PRIVATE_PATHS.some((p) => path === p || path.startsWith(`${p}/`));

function useSiteUrl() {
  const base = String(useRuntimeConfig().public.siteUrl).replace(/\/+$/, "");
  return (path: string) => (/^https?:\/\//i.test(path) ? path : `${base}${path}`);
}

/** Comun a todas las paginas (app.vue). El canonical va sin parametros: ?mesa=3 es la misma carta. */
export function useSiteHead() {
  const route = useRoute();
  const absolute = useSiteUrl();
  const url = computed(() => absolute(route.path.replace(/\/+$/, "") || "/"));
  useHead({
    link: () => (isPrivate(route.path) ? [] : [{ key: "canonical", rel: "canonical", href: url.value }]),
    meta: () => (isPrivate(route.path) ? [{ name: "robots", content: "noindex" }] : []),
  });
  useSeoMeta({
    ogSiteName: SITE_NAME,
    ogType: "website",
    ogLocale: "es_CO",
    ogUrl: () => url.value,
    ogImage: absolute("/compartir.jpg"),
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageAlt: "El rótulo de La Quintaesencia en el escaparate del local",
    twitterCard: "summary_large_image",
  });
}

/** Titulo y descripcion de una pagina, tambien al compartirla. */
export function usePageSeo(title: string, description: string) {
  const full = `${title} · ${SITE_NAME}`;
  useSeoMeta({ title: full, description, ogTitle: full, ogDescription: description });
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** Ficha del local para buscadores (schema.org), con los datos de Configuracion. */
function cafeData(s: SiteSettings, absolute: (path: string) => string) {
  return {
    "@context": "https://schema.org",
    "@type": "CafeOrCoffeeShop",
    "@id": absolute("/#local"),
    name: SITE_NAME,
    alternateName: ["La Quinta", "La Quintaesencia - Café y Conversa"],
    url: absolute("/"),
    image: ["/compartir.jpg", "/local/esquina.webp", "/local/barra.webp"].map(absolute),
    logo: absolute("/icons/icon-512.png"),
    telephone: s.phone ?? undefined,
    email: s.email ?? undefined,
    currenciesAccepted: "COP",
    // Lo mismo que cuenta la pagina /visitanos («Bueno saber»): cambiarlo en los dos sitios.
    paymentAccepted: "Efectivo, transferencia bancaria",
    amenityFeature: ["Wifi para clientes", "Se admiten perros en el interior", "Accesible en silla de ruedas"].map((name) => ({
      "@type": "LocationFeatureSpecification",
      name,
      value: true,
    })),
    address: s.address
      ? {
          "@type": "PostalAddress",
          // La ciudad va en su propio campo: se quita del texto libre de Configuracion.
          streetAddress: s.address.replace(/,\s*Medell[ií]n.*$/i, ""),
          addressLocality: "Medellín",
          addressRegion: "Antioquia",
          addressCountry: "CO",
        }
      : undefined,
    hasMap: s.addressMapUrl ?? undefined,
    openingHoursSpecification: s.openingHours.map((h) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: DAYS[h.weekday - 1],
      opens: h.open,
      closes: h.close,
    })),
    sameAs: [s.socialInstagram, s.socialFacebook, s.socialTiktok].filter(Boolean),
  };
}

function menuData(menu: MenuCategory[]) {
  return {
    "@type": "Menu",
    name: "Carta",
    inLanguage: "es",
    hasMenuSection: menu
      .filter((c) => c.items.length)
      .map((c) => ({
        "@type": "MenuSection",
        name: c.name,
        hasMenuItem: c.items.map((i) => ({
          "@type": "MenuItem",
          name: i.name,
          description: i.description || undefined,
          offers: { "@type": "Offer", price: i.offerPriceCents ?? i.priceCents, priceCurrency: "COP" },
        })),
      })),
  };
}

/** Pone la ficha del local en la pagina; con `menu`, tambien la carta. Solo en el HTML del servidor. */
export function useCafeData(settings: MaybeRefOrGetter<SiteSettings | null | undefined>, menu?: MaybeRefOrGetter<MenuCategory[]>) {
  if (!import.meta.server) return;
  const absolute = useSiteUrl();
  useHead({
    script: () => {
      const s = toValue(settings);
      if (!s) return [];
      const data = { ...cafeData(s, absolute), ...(menu ? { hasMenu: menuData(toValue(menu)) } : {}) };
      // "<" escapado: un texto de la carta no puede cerrar el <script>.
      return [{ key: "ld-local", type: "application/ld+json", innerHTML: JSON.stringify(data).replace(/</g, "\\u003c") }];
    },
  });
}

/** Portada: titulo y ficha del local con la carta. */
export function useMenuSeo(menu: MaybeRefOrGetter<MenuCategory[]>, settings: MaybeRefOrGetter<SiteSettings | undefined>) {
  const title = `${SITE_NAME} · Café de especialidad en La Candelaria, Medellín`;
  const description =
    "Café de especialidad en La Candelaria, Medellín. Consulta la carta con precios: espresso, métodos, bebidas frías, horneados y cócteles. Horario y cómo llegar.";
  useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
  useCafeData(settings, menu);
}
