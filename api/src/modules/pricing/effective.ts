import { Types } from "mongoose";
import { env } from "../../config/env";
import { Offer, OfferDoc, PriceList } from "./model";

const CACHE_MS = 30_000;
const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;

const clockFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: env.storeTimeZone,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
});
const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Fecha ("2027-01-04"), dia de la semana (1 = lunes) y minuto del dia de un instante, en la hora de la tienda. */
export function storeClock(at: Date) {
  const p = Object.fromEntries(clockFormatter.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, weekday: WEEKDAYS[p.weekday], minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Instante de hoy (en la hora de la tienda) a ese minuto del dia, mas `days` dias. */
function atStoreMinute(now: Date, clockMinutes: number, minutes: number, days = 0) {
  const startOfMinute = now.getTime() - (now.getTime() % MINUTE);
  return new Date(startOfMinute + (days * DAY_MINUTES + minutes - clockMinutes) * MINUTE);
}

// Ofertas activas y precios de las tarifas a las que apuntan, guardados un rato: se consultan por
// cada producto de la carta. Guardar o borrar una oferta los vacia.
let cache: { at: number; offers: OfferDoc[]; listPrices: Map<string, Map<string, number>> } | null = null;

export function invalidateOffers() {
  cache = null;
}

async function loadOffers() {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  const offers = await Offer.find({ active: true }).lean();
  const listIds = offers.filter((o) => o.kind === "TARIFA" && o.priceListId).map((o) => o.priceListId!);
  const lists = listIds.length ? await PriceList.find({ _id: { $in: listIds } }).select("items").lean() : [];
  const listPrices = new Map(
    lists.map((l) => [l._id.toString(), new Map(l.items.map((i) => [i.menuItemId.toString(), i.priceCents]))])
  );
  cache = { at: Date.now(), offers, listPrices };
  return cache;
}

interface PricedItem {
  _id: Types.ObjectId;
  categoryId: Types.ObjectId;
  priceCents: number;
}

function inScope(offer: OfferDoc, item: PricedItem) {
  if (offer.scope === "CATEGORIAS") return offer.categoryIds.some((id) => id.equals(item.categoryId));
  if (offer.scope === "PRODUCTOS") return offer.menuItemIds.some((id) => id.equals(item._id));
  return true;
}

/** Si la oferta vale ese dia (dia de la semana y fechas), sin mirar la hora. */
function validOnDay(offer: OfferDoc, date: string, weekday: number) {
  if (!offer.weekdays.includes(weekday)) return false;
  if (offer.startDate && date < offer.startDate) return false;
  if (offer.endDate && date > offer.endDate) return false;
  return true;
}

function runningAt(offer: OfferDoc, clock: ReturnType<typeof storeClock>) {
  return validOnDay(offer, clock.date, clock.weekday) && clock.minutes >= toMinutes(offer.from) && clock.minutes < toMinutes(offer.to);
}

/** Precio base con la oferta (sin suplementos), o null si no lo rebaja. */
export function offerBasePrice(offer: OfferDoc, item: PricedItem, listPrices: Map<string, Map<string, number>>) {
  let price: number | null = null;
  if (offer.kind === "TARIFA") price = listPrices.get(offer.priceListId?.toString() ?? "")?.get(item._id.toString()) ?? null;
  // Con %, a la centena de abajo: el cliente nunca paga mas que el descuento anunciado.
  else if (offer.kind === "PORCENTAJE") price = Math.max(0, Math.floor((item.priceCents * (1 - (offer.percent ?? 0) / 100)) / 100) * 100);
  else if (offer.kind === "PRECIO_FIJO") price = offer.fixedCents ?? null;
  return price !== null && price < item.priceCents ? price : null;
}

export interface AppliedOffer {
  priceCents: number;
  name: string;
  endsAt: Date;
}

/** La oferta que rebaja mas el producto ahora mismo (o null): su precio base, su nombre y cuando acaba. */
export async function bestOffer(item: PricedItem, now = new Date()): Promise<AppliedOffer | null> {
  const { offers, listPrices } = await loadOffers();
  if (!offers.length) return null;
  const clock = storeClock(now);
  let best: AppliedOffer | null = null;
  for (const offer of offers) {
    if (!inScope(offer, item) || !runningAt(offer, clock)) continue;
    const price = offerBasePrice(offer, item, listPrices);
    if (price === null || (best && best.priceCents <= price)) continue;
    best = { priceCents: price, name: offer.name, endsAt: atStoreMinute(now, clock.minutes, toMinutes(offer.to)) };
  }
  return best;
}

/**
 * Proximo instante en que empieza o acaba alguna oferta activa (en los proximos 8 dias), para que
 * la carta abierta vuelva a pedir los precios justo entonces.
 */
export async function nextOfferChange(now = new Date()): Promise<Date | null> {
  const { offers } = await loadOffers();
  const clock = storeClock(now);
  let next: Date | null = null;
  const consider = (d: Date) => {
    if (d.getTime() > now.getTime() && (!next || d < next)) next = d;
  };
  for (const offer of offers) {
    for (let days = 0; days <= 8; days++) {
      const dayStart = atStoreMinute(now, clock.minutes, 0, days);
      const day = storeClock(new Date(dayStart.getTime() + 12 * 60 * MINUTE));
      if (!validOnDay(offer, day.date, day.weekday)) continue;
      consider(atStoreMinute(now, clock.minutes, toMinutes(offer.from), days));
      consider(atStoreMinute(now, clock.minutes, toMinutes(offer.to), days));
    }
  }
  return next;
}

export interface MenuOffer {
  offer: OfferDoc;
  runningNow: boolean;
  /** En marcha: cuando acaba hoy. */
  endsAt: Date | null;
  /** Sin empezar: cuando empieza la proxima vez. */
  nextStartAt: Date | null;
}

/**
 * Ofertas activas para anunciar en la carta: las que estan en marcha y las que empiezan en los
 * proximos 7 dias (p. ej. "De 8 a 11" a las 3 de la tarde). Primero las que estan en marcha y luego
 * por la hora a la que empiezan.
 */
export async function menuOffers(now = new Date()): Promise<MenuOffer[]> {
  const { offers } = await loadOffers();
  const clock = storeClock(now);
  const result: MenuOffer[] = [];
  for (const offer of offers) {
    if (runningAt(offer, clock)) {
      result.push({ offer, runningNow: true, endsAt: atStoreMinute(now, clock.minutes, toMinutes(offer.to)), nextStartAt: null });
      continue;
    }
    for (let days = 0; days <= 7; days++) {
      const dayStart = atStoreMinute(now, clock.minutes, 0, days);
      const day = storeClock(new Date(dayStart.getTime() + 12 * 60 * MINUTE));
      if (!validOnDay(offer, day.date, day.weekday)) continue;
      const start = atStoreMinute(now, clock.minutes, toMinutes(offer.from), days);
      if (start.getTime() <= now.getTime()) continue; // la de hoy ya ha pasado
      result.push({ offer, runningNow: false, endsAt: null, nextStartAt: start });
      break;
    }
  }
  return result.sort(
    (a, b) => Number(b.runningNow) - Number(a.runningNow) || (a.nextStartAt?.getTime() ?? 0) - (b.nextStartAt?.getTime() ?? 0)
  );
}

/** Si una oferta esta en marcha en ese instante (para la lista de ofertas). */
export function offerRunningNow(offer: OfferDoc, now = new Date()) {
  return offer.active && runningAt(offer, storeClock(now));
}
