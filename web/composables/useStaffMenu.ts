import {
  BookOpen,
  Calculator,
  CalendarClock,
  Coins,
  Camera,
  ChefHat,
  ClipboardList,
  Coffee,
  ExternalLink,
  History,
  IdCard,
  ImageIcon,
  LayoutDashboard,
  ListTodo,
  Megaphone,
  MessageSquareHeart,
  Package,
  Scale,
  Settings,
  Share2,
  SquarePen,
  Tags,
  Truck,
  Users,
} from "lucide-vue-next";
import type { Component } from "vue";
import { useStaffAuth } from "~/composables/useAuth";
import {
  goToSection,
  STAFF_GROUPS,
  STAFF_SECTIONS,
  useShownStaffBadges,
  useStaffSection,
  useVisibleSections,
  type StaffSectionId,
} from "~/composables/useStaffSections";

/**
 * Lo que comparten los dos menus del panel: el de la barra superior (StaffNav: desplegables en
 * escritorio, panel lateral en el movil) y la columna de la izquierda de la tablet en horizontal
 * (StaffSidebar). Grupos con sus secciones y contadores, iconos y acciones de la cuenta.
 */
export interface StaffMenuEntry {
  id: StaffSectionId | "ver-carta";
  label: string;
  badge?: number;
  danger?: boolean;
  external?: boolean;
}

// Icono de cada entrada de menu (la carta publica abre en otra pestaña: icono de enlace externo).
export const STAFF_ENTRY_ICONS: Record<StaffMenuEntry["id"], Component> = {
  cola: ClipboardList,
  tomar: SquarePen,
  historial: History,
  resumen: LayoutDashboard,
  inventario: Package,
  recetario: ChefHat,
  caja: Calculator,
  horarios: CalendarClock,
  tareas: ListTodo,
  opiniones: MessageSquareHeart,
  clientes: Users,
  personal: IdCard,
  operativos: Coins,
  competencia: Scale,
  proveedores: Truck,
  carta: BookOpen,
  precios: Tags,
  fotos: Camera,
  "mis-fotos": Camera,
  cafe: Coffee,
  portada: ImageIcon,
  novedades: Megaphone,
  redes: Share2,
  pie: Settings,
  "ver-carta": ExternalLink,
};

export function useStaffMenu() {
  const { staff, logout, setViewAs } = useStaffAuth();
  // Quien aparece en el menu: en una cuenta compartida, la persona elegida.
  const person = computed(() => staff.value?.actingAs ?? staff.value);
  const section = useStaffSection();
  const visibleSections = useVisibleSections();
  const badges = useShownStaffBadges();

  const roleLabel = computed(() =>
    staff.value?.viewAs ? "Gestión, viendo como barra" : staff.value?.role === "gestion" ? "Gestión" : "Barra"
  );

  // Pedidos en cola: aviso normal. Insumos bajo minimo: aviso en rojo.
  function badgeFor(id: StaffSectionId) {
    return { badge: badges.value[id] || 0, danger: id === "inventario" };
  }

  const groups = computed(() => {
    const visible = visibleSections.value;
    return STAFF_GROUPS.map((g) => {
      const entries: StaffMenuEntry[] = visible
        .filter((s) => s.group === g.id)
        .map((s) => ({ id: s.id, label: s.label, ...badgeFor(s.id) }));
      // La carta publica, para ver como la ve el cliente (en otra pestaña: el panel sigue abierto).
      if (g.id === "web") entries.push({ id: "ver-carta", label: "Ver carta pública", external: true });
      const badge = entries.reduce((sum, e) => sum + (e.badge ?? 0), 0);
      return { ...g, entries, badge, danger: entries.some((e) => e.danger && e.badge) };
    }).filter((g) => g.entries.length);
  });

  const totalBadge = computed(() => groups.value.reduce((sum, g) => sum + g.badge, 0));
  const currentGroup = computed(() => STAFF_SECTIONS.find((s) => s.id === section.value)?.group);
  const currentLabel = computed(() => STAFF_SECTIONS.find((s) => s.id === section.value)?.label ?? "Menú");

  function entryAttrs(entry: StaffMenuEntry) {
    return entry.external
      ? { href: "/", target: "_blank", rel: "noopener" }
      : { type: "button", "aria-current": entry.id === section.value ? "page" : undefined };
  }

  function goTo(entry: Pick<StaffMenuEntry, "id" | "external">) {
    if (!entry.external) goToSection(entry.id as StaffSectionId);
  }

  const switchingView = ref(false);
  /** Gestion: ver el panel como barra, o volver. */
  async function toggleViewAs() {
    if (switchingView.value) return;
    switchingView.value = true;
    try {
      await setViewAs(staff.value?.viewAs ? null : "barra");
    } finally {
      switchingView.value = false;
    }
  }

  async function doLogout() {
    await logout();
    await navigateTo("/staff");
  }

  return {
    staff,
    person,
    section,
    roleLabel,
    badges,
    groups,
    totalBadge,
    currentGroup,
    currentLabel,
    entryAttrs,
    goTo,
    switchingView,
    toggleViewAs,
    doLogout,
  };
}
