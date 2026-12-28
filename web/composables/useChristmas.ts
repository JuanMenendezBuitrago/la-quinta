import { SITE_SETTINGS_QUERY, type SiteSettings } from "~/composables/useSiteSettings";

/**
 * Del 1 de diciembre al festivo de Reyes, incluido (en Colombia, el primer lunes desde el 6 de
 * enero), con la fecha de Colombia sea cual sea la del dispositivo.
 */
export function isChristmasSeason(now = new Date()) {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  if (month === 12) return true;
  if (month !== 1) return false;
  const weekday = new Date(Date.UTC(year, 0, 6)).getUTCDay();
  return day <= 6 + ((8 - weekday) % 7);
}

/** Si toca enseñar la decoracion de Navidad: en fechas y sin desactivar en Configuración › Carta. */
export function useChristmas() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => !!result.value?.siteSettings.christmasEnabled && isChristmasSeason());
}
