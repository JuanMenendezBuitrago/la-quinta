import { useOrderQueueEnabled } from "~/composables/useSiteSettings";
import { canPublishSocial } from "~/composables/useAuth";

type StaffRole = "barra" | "gestion";

// Secciones del panel de personal y como se agrupan en el menu superior. La seccion activa va
// en la URL (/staff?s=inventario): el menu vive en app.vue y la pagina solo la lee.
export const STAFF_GROUPS = [
  { id: "pedidos", label: "Pedidos" },
  { id: "local", label: "Local" },
  { id: "web", label: "Web" },
] as const;

export const STAFF_SECTIONS = [
  { id: "cola", label: "Cola", group: "pedidos", roles: ["barra", "gestion"] },
  { id: "tomar", label: "Tomar pedido", group: "pedidos", roles: ["barra", "gestion"] },
  { id: "historial", label: "Historial", group: "pedidos", roles: ["barra", "gestion"] },
  // Lo de hoy, lo que se debe al personal, clientes nuevos y valoraciones: lleva sueldos, como "Personal".
  { id: "resumen", label: "Resumen", group: "local", roles: ["gestion"] },
  { id: "inventario", label: "Inventario", group: "local", roles: ["barra", "gestion"] },
  // Como se elabora cada producto (ingredientes, pasos con fotos, tiempo): se edita en Inventario.
  { id: "recetario", label: "Recetario", group: "local", roles: ["barra", "gestion"] },
  // Solo gestion: lo cobrado, los descuadres y los gastos son cifras del negocio.
  { id: "caja", label: "Cierre de caja", group: "local", roles: ["gestion"] },
  // Lo que cuesta tener abierto el local (gastos fijos y sueldos): solo gestion y, por los sueldos, con su propia cuenta.
  { id: "operativos", label: "Gastos operativos", group: "local", roles: ["gestion"] },
  // Turnos del personal: todos los ven, solo gestion los cambia.
  { id: "horarios", label: "Horarios", group: "local", roles: ["barra", "gestion"] },
  // Tareas asignadas al personal: todos las ven y las dan por hechas, solo gestion las crea y cambia.
  { id: "tareas", label: "Tareas", group: "local", roles: ["barra", "gestion"] },
  // Solo gestion: muestra datos personales (la politica de privacidad limita el acceso a quien lo necesita).
  { id: "clientes", label: "Clientes", group: "local", roles: ["barra", "gestion"] },
  { id: "personal", label: "Personal", group: "local", roles: ["gestion"] },
  // Opiniones de los clientes (con su nombre: datos personales, solo gestion).
  { id: "opiniones", label: "Opiniones", group: "local", roles: ["gestion"] },
  // Precios de otras cafeterias frente a los nuestros (menus leidos con Claude).
  { id: "competencia", label: "Competencia", group: "local", roles: ["gestion"] },
  // Proveedores: contacto, precios de lo que les compramos y sus archivos (listas de precios...).
  { id: "proveedores", label: "Proveedores", group: "local", roles: ["gestion"] },
  { id: "carta", label: "Carta", group: "web", roles: ["gestion"] },
  // Subidas de precios programadas, tarifas guardadas ("Precios 2026") e historial de cada precio.
  { id: "precios", label: "Precios", group: "web", roles: ["gestion"] },
  // Fotos de clientes de lo que pidieron y del personal: se moderan antes de salir en la carta.
  { id: "fotos", label: "Fotos de productos", group: "web", roles: ["gestion"] },
  { id: "cafe", label: "Café en grano", group: "web", roles: ["gestion"] },
  { id: "portada", label: "Portada", group: "web", roles: ["gestion"] },
  // Correos de novedades a los clientes que lo han autorizado (datos personales: solo gestion).
  { id: "novedades", label: "Novedades", group: "web", roles: ["gestion"] },
  // Publicar en las redes sociales del local: con el permiso «Redes sociales» (cualquier rol; gestion siempre).
  { id: "redes", label: "Redes sociales", group: "web", roles: ["gestion"], socialMedia: true },
  // id "pie": nombre historico (enlaces /staff?s=pie); ahora incluye tambien los pedidos de clientes.
  { id: "pie", label: "Configuración", group: "web", roles: ["gestion"] },
  // Apartado de cada persona (menu de su sesion, no de los grupos): fotos reales de los productos
  // para sustituir las generadas con IA.
  { id: "mis-fotos", label: "Mis fotos de productos", group: "cuenta", roles: ["barra", "gestion"] },
] as const satisfies readonly { id: string; label: string; group: string; roles: readonly StaffRole[]; socialMedia?: boolean }[];

export type StaffSectionId = (typeof STAFF_SECTIONS)[number]["id"];
export type StaffGroupId = (typeof STAFF_GROUPS)[number]["id"];

/** Secciones de ese rol, y las del permiso «Redes sociales» si lo tiene. */
export function sectionsFor(role: string | undefined, socialMedia = false) {
  return STAFF_SECTIONS.filter(
    (s) => (s.roles as readonly string[]).includes(role ?? "") || ("socialMedia" in s && s.socialMedia && socialMedia)
  );
}

/**
 * Secciones que ve el personal con sesion: las de su rol, sin "Cola" si esta desactivada. En una
 * cuenta compartida con alguien elegido, sin "Resumen", "Personal" ni "Gastos operativos": las cuentas y los
 * sueldos solo se ven entrando con la propia.
 */
export function useVisibleSections() {
  const queueEnabled = useOrderQueueEnabled();
  return computed(() => {
    const staff = useState<{ role: string; actingAs?: unknown; socialMedia?: boolean } | null>("lq-staff").value;
    return sectionsFor(staff?.role, canPublishSocial(staff)).filter(
      (s) => (queueEnabled.value || s.id !== "cola") && !(staff?.actingAs && (s.id === "resumen" || s.id === "personal" || s.id === "operativos"))
    );
  });
}

/**
 * Seccion activa segun la URL. Sin seccion (al entrar) o si no se ve: gestion con su propia cuenta, el
 * resumen; los demas, la cola (o, sin cola, tomar pedido). En una cuenta compartida no se abre en el
 * resumen aunque sea de gestion: es la de la tablet del mostrador, y lleva sueldos.
 */
export function useStaffSection() {
  const route = useRoute();
  const visible = useVisibleSections();
  const staff = useState<{ shared?: boolean } | null>("lq-staff");
  return computed<StaffSectionId>(() => {
    const requested = route.query.s;
    const match = visible.value.find((s) => s.id === requested);
    if (match) return match.id;
    const sees = (id: StaffSectionId) => visible.value.some((s) => s.id === id);
    if (sees("resumen") && !staff.value?.shared) return "resumen";
    return sees("cola") ? "cola" : "tomar";
  });
}

export function goToSection(id: StaffSectionId) {
  return navigateTo({ path: "/staff", query: { s: id } });
}

/**
 * Contadores que la pagina del panel publica para los menus (pedidos en cola, insumos bajo minimo).
 */
export function useStaffBadges() {
  return useState<Partial<Record<StaffSectionId, number>>>("lq-staff-badges", () => ({}));
}

/** Fotos de clientes pendientes de moderar: la pide la pagina del panel y la actualiza la moderacion. */
export function usePendingPhotosCount() {
  return useState<number>("lq-pending-photos", () => 0);
}

/**
 * Los contadores para pintarlos en los menus: vacios hasta montar. La cabecera y la barra inferior
 * se pintan antes que la pagina, que los calcula con datos que en el SSR aun no han llegado; si se
 * pintaran ya al hidratar, el navegador los mostraria y el servidor no (aviso de hidratacion).
 */
export function useShownStaffBadges() {
  const badges = useStaffBadges();
  const mounted = ref(false);
  onMounted(() => (mounted.value = true));
  return computed<Partial<Record<StaffSectionId, number>>>(() => (mounted.value ? badges.value : {}));
}
