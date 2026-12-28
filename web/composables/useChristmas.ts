import { SITE_SETTINGS_QUERY, type SiteSettings } from "~/composables/useSiteSettings";

/** Fecha en Colombia, sea cual sea la del dispositivo. */
function bogotaDate(now: Date) {
  const [year, month, day] = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now)
    .split("-")
    .map(Number);
  return { year, month, day };
}

/**
 * Del 1 de diciembre al festivo de Reyes, incluido (en Colombia, el primer lunes desde el 6 de
 * enero).
 */
export function isChristmasSeason(now = new Date()) {
  const { year, month, day } = bogotaDate(now);
  if (month === 12) return true;
  if (month !== 1) return false;
  const weekday = new Date(Date.UTC(year, 0, 6)).getUTCDay();
  return day <= 6 + ((8 - weekday) % 7);
}

/** Lo que felicitan los fuegos artificiales: el 31 de diciembre y el 1 de enero; si no, null. */
export function newYearGreeting(now = new Date()) {
  const { year, month, day } = bogotaDate(now);
  if (month === 12 && day === 31) return "Año Nuevo";
  if (month === 1 && day === 1) return String(year);
  return null;
}

/** Si toca enseñar la decoracion de Navidad: en fechas y sin desactivar en Configuración › Carta. */
export function useChristmas() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => !!result.value?.siteSettings.christmasEnabled && isChristmasSeason());
}
