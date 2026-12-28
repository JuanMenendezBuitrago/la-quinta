import { gql } from "graphql-tag";
import type { HomeInstagramPosition } from "./useLatestInstagram";
import { shortPrice } from "./useMenu";

// Compartida entre el pie de pagina (lectura) y el panel de personal (lectura + edicion),
// asi el shape de datos no se puede desincronizar entre ambos.
export const SITE_SETTINGS_QUERY = gql`
  query SiteSettings {
    siteSettings {
      address
      addressMapUrl
      googleReviewUrl
      openingHours {
        weekday
        open
        close
      }
      schedule {
        label
        hours
      }
      phone
      email
      socialInstagram
      socialFacebook
      socialTiktok
      socialWhatsapp
      legalName
      taxId
      privacyEmail
      staffOnlyOrders
      orderQueueEnabled
      showInactiveStaff
      menuPhotosEnabled
      menuPriceFormat
      homeInstagramEnabled
      homeInstagramPosition
      christmasEnabled
      packagingFeeCents
      copPerEur
      ticketPrintingEnabled
      rewardThresholdStamps
      rewardMenuItemId
      rewardMenuItemName
      rewardText
      maxPhotoStampsPerCard
      stampsMode
      stampsPerOrder
      stampsPerItem
      stampsCategoryIds
      stampsCategoryNames
      stampsAmountCents
    }
  }
`;

// Wifi para los clientes: solo para el personal (la API la rechaza sin sesion de personal), por
// eso va aparte de SITE_SETTINGS_QUERY, que es publica.
export const WIFI_SETTINGS_QUERY = gql`
  query WifiSettings {
    wifiSettings {
      ssid
      password
    }
  }
`;
export interface WifiSettings {
  ssid: string | null;
  password: string | null;
}

export const UPDATE_SITE_SETTINGS = gql`
  mutation UpdateSiteSettings($input: SiteSettingsInput!) {
    updateSiteSettings(input: $input) {
      address
      addressMapUrl
      googleReviewUrl
      openingHours {
        weekday
        open
        close
      }
      schedule {
        label
        hours
      }
      phone
      email
      socialInstagram
      socialFacebook
      socialTiktok
      socialWhatsapp
      legalName
      taxId
      privacyEmail
      staffOnlyOrders
      orderQueueEnabled
      showInactiveStaff
      menuPhotosEnabled
      menuPriceFormat
      homeInstagramEnabled
      homeInstagramPosition
      christmasEnabled
      packagingFeeCents
      copPerEur
      ticketPrintingEnabled
      rewardThresholdStamps
      rewardMenuItemId
      rewardMenuItemName
      rewardText
      maxPhotoStampsPerCard
      stampsMode
      stampsPerOrder
      stampsPerItem
      stampsCategoryIds
      stampsCategoryNames
      stampsAmountCents
    }
  }
`;

export interface ScheduleLine {
  label: string;
  hours: string;
}

/** Horario de un dia, en hora de la tienda. weekday: 1 = lunes ... 7 = domingo. */
export interface OpeningHours {
  weekday: number;
  open: string;
  close: string;
}

export interface SiteSettings {
  address: string | null;
  addressMapUrl: string | null;
  /** Enlace para escribir una reseña en Google; sin él no se invita a dejarla allí. */
  googleReviewUrl: string | null;
  /** Dias abiertos; el que no aparece, la tienda esta cerrada. */
  openingHours: OpeningHours[];
  /** Lineas para mostrar, generadas por la API a partir de openingHours. */
  schedule: ScheduleLine[];
  phone: string | null;
  email: string | null;
  socialInstagram: string | null;
  socialFacebook: string | null;
  socialTiktok: string | null;
  socialWhatsapp: string | null;
  legalName: string | null;
  taxId: string | null;
  privacyEmail: string | null;
  /** Solo el personal crea pedidos: el cliente ve la carta y sus pedidos, pero no puede pedir. */
  staffOnlyOrders: boolean;
  /** Cola de pedidos. Desactivada: solo "Guardar y pagar" y sin pedidos desde la web. */
  orderQueueEnabled: boolean;
  /** Listado de "Personal": si muestra tambien las cuentas desactivadas. */
  showInactiveStaff: boolean;
  /** Fotos de los productos en la carta publica; sin ellas, se muestra la descripcion. */
  menuPhotosEnabled: boolean;
  /** Precios de la carta publica: NORMAL ("$ 5.500"), SIN_SIMBOLO ("5.500") o ABREVIADO ("5,5k"). */
  menuPriceFormat: "NORMAL" | "SIN_SIMBOLO" | "ABREVIADO";
  /** Ultima publicacion de Instagram en la portada: si sale y donde (ver useLatestInstagram.ts). */
  homeInstagramEnabled: boolean;
  homeInstagramPosition: HomeInstagramPosition;
  /** Decoracion de Navidad en la web del cliente (solo en sus fechas, ver useChristmas.ts). */
  christmasEnabled: boolean;
  /** Recargo por empaque de cada pedido para llevar (pesos). 0 = sin recargo. */
  packagingFeeCents: number;
  copPerEur: number;
  /** Boton "Imprimir ticket" del panel (impresora termica por RawBT en la tablet Android). */
  ticketPrintingEnabled: boolean;
  /** Sellos que hacen falta para canjear la recompensa. */
  rewardThresholdStamps: number;
  /** Producto que se lleva gratis al canjear (el canje solo vale para el); null: cualquiera. */
  rewardMenuItemId: string | null;
  rewardMenuItemName: string | null;
  /** Texto libre de la recompensa ("un café a elegir") cuando no es un producto; solo se enseña. */
  rewardText: string | null;
  /** Sellos por foto publicada que puede sumar cada tarjeta; null: sin tope. */
  maxPhotoStampsPerCard: number | null;
  /** Como se ganan los sellos; de los tres valores siguientes solo cuenta el del modo elegido. */
  stampsMode: StampsMode;
  stampsPerOrder: number;
  stampsPerItem: number;
  /** Modo PRODUCTO: categorias de la carta que suman sellos; null = todas. */
  stampsCategoryIds: string[] | null;
  /** Sus nombres, en el orden de la carta (vacio si cuentan todas). */
  stampsCategoryNames: string[];
  /** Pesos pagados en productos por cada sello (modo IMPORTE). */
  stampsAmountCents: number;
}

export type StampsMode = "PEDIDO" | "PRODUCTO" | "IMPORTE";

/**
 * Si el cliente puede anadir productos y hacer pedidos desde la web. Mismo query que el pie de
 * pagina: sale de la cache de Apollo (y en SSR ya viene resuelto, sin parpadeo de botones).
 * Mientras no se sabe, se ocultan los controles: mejor no ofrecer algo que la API rechazaria.
 */
export function useCustomerOrdering() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  // Sin cola, nadie veria el pedido para prepararlo: la API tambien lo rechaza.
  return computed(
    () => result.value?.siteSettings.staffOnlyOrders === false && result.value.siteSettings.orderQueueEnabled !== false
  );
}

/**
 * Si la cola de pedidos esta activa (la seccion "Cola" y el boton "Hacer pedido"). Mientras no se
 * sabe, se da por activa: es lo normal y asi no parpadea el menu.
 */
export function useOrderQueueEnabled() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => result.value?.siteSettings.orderQueueEnabled !== false);
}

/**
 * Si la carta publica muestra las fotos de los productos. Mientras no se sabe, si: es lo normal y
 * asi no cambia el muro al cargar.
 */
export function useMenuPhotosEnabled() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => result.value?.siteSettings.menuPhotosEnabled !== false);
}

/**
 * Formato de los precios de la carta publica (Configuracion > Carta): devuelve la funcion que
 * pinta un precio. Mientras no se sabe, abreviado (el valor por defecto).
 */
export function useMenuPriceFormat() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  const format = computed(() => result.value?.siteSettings.menuPriceFormat ?? "ABREVIADO");
  // Sin "$" (abreviado o sin simbolo): al pasar el raton se ve el precio completo.
  const abbreviated = computed(() => format.value !== "NORMAL");
  const fullPrice = (pesos: number) => pesos.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
  return {
    abbreviated,
    /** Precio de la carta en el formato elegido. */
    menuPrice: (pesos: number) =>
      format.value === "NORMAL"
        ? fullPrice(pesos)
        : format.value === "SIN_SIMBOLO"
          ? pesos.toLocaleString("es-CO", { maximumFractionDigits: 0 })
          : shortPrice(pesos),
    fullPrice,
  };
}

/**
 * Recargo por empaque vigente, para mostrarlo antes de pedir (el que cuenta lo pone la API al
 * crear el pedido). Misma consulta, desde la cache de Apollo.
 */
export function usePackagingFee() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => result.value?.siteSettings.packagingFeeCents ?? 0);
}

/** Pesos por euro de la configuracion, para la referencia en euros de «Precios». */
export function useCopPerEur() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => result.value?.siteSettings.copPerEur ?? 3800);
}

/**
 * Como se ganan los sellos, en una frase para el cliente ("Ganas 1 sello por cada producto").
 * Misma consulta, desde la cache de Apollo; vacio mientras no carga.
 */
export function useStampsRuleText() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => {
    const s = result.value?.siteSettings;
    if (!s) return "";
    const stamps = (n: number) => `${n} ${n === 1 ? "sello" : "sellos"}`;
    if (s.stampsMode === "PEDIDO") return `Ganas ${stamps(s.stampsPerOrder)} por cada pedido.`;
    if (s.stampsMode === "PRODUCTO") {
      const names = s.stampsCategoryNames ?? [];
      if (!s.stampsCategoryIds || !names.length) return `Ganas ${stamps(s.stampsPerItem)} por cada producto que pides.`;
      const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} o ${names[names.length - 1]}`;
      return `Ganas ${stamps(s.stampsPerItem)} por cada producto de ${list} que pides.`;
    }
    const amount = s.stampsAmountCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
    return `Ganas 1 sello por cada ${amount} de consumo.`;
  });
}

/** Sellos que hacen falta para un producto gratis (para enseñarlo antes de tener cuenta). */
export function useRewardThreshold() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => result.value?.siteSettings.rewardThresholdStamps ?? 10);
}

/**
 * Producto de la recompensa ({ id, name }) o null si vale cualquiera. Misma consulta, desde la
 * cache de Apollo.
 */
export function useRewardProduct() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => {
    const s = result.value?.siteSettings;
    return s?.rewardMenuItemId && s.rewardMenuItemName ? { id: s.rewardMenuItemId, name: s.rewardMenuItemName } : null;
  });
}

/** Lo que se lleva gratis, para los textos: "un Americano", el texto libre tal cual o "un producto". */
export function useRewardLabel() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  const reward = useRewardProduct();
  return computed(() => (reward.value ? `un ${reward.value.name}` : result.value?.siteSettings.rewardText || "un producto"));
}

/** Tope de sellos por foto de cada tarjeta, o null sin tope. Misma consulta, desde la cache. */
export function useMaxPhotoStamps() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => result.value?.siteSettings.maxPhotoStampsPerCard ?? null);
}

/**
 * Enlace para escribir una reseña en la ficha de Google, o null si no está configurado (o no es
 * una dirección web): entonces no se muestra el botón. Misma consulta, desde la caché.
 */
export function useGoogleReviewUrl() {
  const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
  return computed(() => {
    const url = result.value?.siteSettings.googleReviewUrl?.trim();
    return url && /^https?:\/\//i.test(url) ? url : null;
  });
}
