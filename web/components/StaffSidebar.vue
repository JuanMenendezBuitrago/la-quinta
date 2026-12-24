<template>
  <!-- Menu del panel en la tablet en horizontal (y pantallas apaisadas de 900 px o mas): columna fija
       a la izquierda que sustituye a los desplegables de la barra superior (StaffNav), para que el
       contenido use todo el ancho. Plegada (por defecto) solo lleva iconos (el nombre en el title, al
       pasar el raton); desplegada, tambien los nombres. Se recuerda en este dispositivo. Fuera de ese tamaño no se muestra (ver el CSS global
       en assets/main.css, que reserva su ancho con --sidebar-w). -->
  <nav ref="navEl" class="staff-sidebar" :class="{ expanded }" aria-label="Panel de personal">
    <button
      type="button"
      class="side-toggle"
      :aria-expanded="expanded"
      :aria-label="expanded ? 'Plegar el menú' : 'Desplegar el menú'"
      :title="expanded ? 'Plegar el menú' : 'Desplegar el menú'"
      @click="setExpanded(!expanded)"
    >
      <PanelLeftClose v-if="expanded" :size="20" :stroke-width="1.8" />
      <PanelLeftOpen v-else :size="20" :stroke-width="1.8" />
    </button>

    <div class="side-groups">
      <div v-for="group in groups" :key="group.id" class="side-group" :class="{ open: openGroups.has(group.id) }">
        <!-- Cada grupo se pliega y despliega con su titulo; al entrar, todos plegados -->
        <button
          type="button"
          class="side-entry side-group-btn"
          :class="{ active: group.id === currentGroup && !openGroups.has(group.id) }"
          :aria-expanded="openGroups.has(group.id)"
          :aria-label="expanded ? undefined : groupAria(group)"
          :title="expanded ? undefined : group.label"
          @click="toggleGroup(group.id)"
        >
          <span class="side-icon">
            <component :is="GROUP_ICONS[group.id]" :size="20" :stroke-width="1.8" />
            <span v-if="group.badge && !expanded && !openGroups.has(group.id)" class="side-dot" :class="{ danger: group.danger }" aria-hidden="true">{{ group.badge }}</span>
          </span>
          <span class="side-label">{{ group.label }}</span>
          <span v-if="group.badge && expanded && !openGroups.has(group.id)" class="side-badge" :class="{ danger: group.danger }">{{ group.badge }}</span>
          <ChevronDown class="side-chevron" :size="16" :stroke-width="2" aria-hidden="true" />
        </button>
        <ExpandTransition>
          <div v-if="openGroups.has(group.id)" class="side-entries">
            <component
              :is="entry.external ? 'a' : 'button'"
              v-for="entry in group.entries"
              :key="entry.id"
              v-bind="entryAttrs(entry)"
              class="side-entry"
              :class="{ current: entry.id === section }"
              :aria-label="expanded ? undefined : entryAria(entry)"
              :title="expanded ? undefined : entry.label"
              @click="select(entry)"
            >
              <span class="side-icon">
                <component :is="ENTRY_ICONS[entry.id]" :size="20" :stroke-width="1.8" />
                <span v-if="entry.badge && !expanded" class="side-dot" :class="{ danger: entry.danger }" aria-hidden="true">{{ entry.badge }}</span>
              </span>
              <span class="side-label">{{ entry.label }}</span>
              <span v-if="entry.badge && expanded" class="side-badge" :class="{ danger: entry.danger }">{{ entry.badge }}</span>
            </component>
          </div>
        </ExpandTransition>
      </div>
    </div>

    <!-- Sesion: abajo, con el menu de la cuenta hacia arriba -->
    <div class="side-account">
      <button
        type="button"
        class="side-entry account-btn"
        :aria-expanded="accountOpen"
        :aria-label="expanded ? undefined : `Cuenta: ${person?.name ?? ''}`"
        :title="expanded ? undefined : person?.name"
        @click="accountOpen = !accountOpen"
      >
        <span class="side-icon"><UserAvatar :avatar="person?.avatar" :name="person?.name" :size="26" /></span>
        <span class="side-label">{{ person?.name }}</span>
      </button>
      <ul v-if="accountOpen" class="account-menu">
        <li class="who muted">
          <template v-if="staff?.actingAs">{{ person?.name }} · en la cuenta {{ staff.name }} ({{ roleLabel }})</template>
          <template v-else>{{ person?.name }} · {{ roleLabel }}</template>
        </li>
        <li v-if="staff?.viewAs || staff?.role === 'gestion'">
          <button type="button" class="menu-item" :disabled="switchingView" @click="viewAs">
            <component :is="staff?.viewAs ? EyeOff : Eye" :size="16" :stroke-width="1.8" />
            {{ staff?.viewAs ? "Volver a gestión" : "Ver como barra" }}
          </button>
        </li>
        <li v-if="!staff?.shared">
          <button type="button" class="menu-item" @click="openProfile">
            <CircleUserRound :size="16" :stroke-width="1.8" />
            Mi perfil
          </button>
        </li>
        <li>
          <button
            type="button"
            class="menu-item"
            :class="{ current: section === 'mis-fotos' }"
            :aria-current="section === 'mis-fotos' ? 'page' : undefined"
            @click="select({ id: 'mis-fotos', label: 'Mis fotos de productos' })"
          >
            <Camera :size="16" :stroke-width="1.8" />
            Mis fotos de productos
          </button>
        </li>
        <li>
          <button type="button" class="menu-item" @click="leave">
            <LogOut :size="16" :stroke-width="1.8" />
            Salir
          </button>
        </li>
      </ul>
    </div>

    <StaffProfileDialog ref="profileDialog" />
  </nav>
</template>

<script setup lang="ts">
import ExpandTransition from "~/components/ExpandTransition.vue";
import { Camera, ChevronDown, CircleUserRound, Eye, EyeOff, Globe, LogOut, PanelLeftClose, PanelLeftOpen, ReceiptText, Store } from "lucide-vue-next";
import type { Component } from "vue";
import UserAvatar from "~/components/UserAvatar.vue";
import StaffProfileDialog from "~/components/StaffProfileDialog.vue";
import { STAFF_ENTRY_ICONS as ENTRY_ICONS, useStaffMenu, type StaffMenuEntry } from "~/composables/useStaffMenu";
import type { StaffGroupId } from "~/composables/useStaffSections";

const { staff, person, section, roleLabel, groups, currentGroup, entryAttrs, goTo, switchingView, toggleViewAs, doLogout } = useStaffMenu();

/** Plegada por defecto (mas sitio para la cola); lo elegido se recuerda en este dispositivo. */
const STORAGE_KEY = "lq-staff-sidebar-expanded";
const expanded = ref(false);
function setExpanded(value: boolean) {
  expanded.value = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    // sin almacenamiento (modo privado): solo para esta visita
  }
}

const GROUP_ICONS: Record<StaffGroupId, Component> = { pedidos: ReceiptText, local: Store, web: Globe };

/** Grupos desplegados: al entrar, ninguno (el del apartado abierto se marca en su titulo). */
const openGroups = ref(new Set<StaffGroupId>());
function toggleGroup(id: StaffGroupId) {
  const next = new Set(openGroups.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  openGroups.value = next;
}
function groupAria(group: { label: string; badge: number }) {
  return group.badge ? `${group.label} (${group.badge})` : group.label;
}

function entryAria(entry: StaffMenuEntry) {
  return entry.badge ? `${entry.label} (${entry.badge})` : entry.label;
}

const accountOpen = ref(false);
const navEl = ref<HTMLElement | null>(null);
const profileDialog = ref<InstanceType<typeof StaffProfileDialog> | null>(null);

function select(entry: Pick<StaffMenuEntry, "id" | "label" | "external">) {
  accountOpen.value = false;
  goTo(entry);
}
async function viewAs() {
  await toggleViewAs();
  accountOpen.value = false;
}
function openProfile() {
  accountOpen.value = false;
  profileDialog.value?.open();
}
async function leave() {
  accountOpen.value = false;
  await doLogout();
}

// El menu de la cuenta se cierra al tocar fuera o con Escape.
function onPointerDown(e: PointerEvent) {
  if (accountOpen.value && navEl.value && !navEl.value.querySelector(".side-account")?.contains(e.target as Node)) accountOpen.value = false;
}
function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") accountOpen.value = false;
}
onMounted(() => {
  try {
    expanded.value = localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    // sin almacenamiento: plegada
  }
  document.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("keydown", onKeydown);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", onPointerDown);
  document.removeEventListener("keydown", onKeydown);
});
</script>

<style scoped>
/* Solo en pantallas apaisadas de 900 px o mas (el mismo corte que --sidebar-w en assets/main.css) */
.staff-sidebar { display: none; }

@media (min-width: 900px) and (orientation: landscape) {
  .staff-sidebar {
    position: fixed;
    top: 0;
    left: 0;
    bottom: 0;
    z-index: 86; /* sobre la barra inferior (80) y la cabecera (85), para su menu de la cuenta */
    width: var(--sidebar-w);
    display: flex;
    flex-direction: column;
    /* El nav { align-items: center } de app.vue tambien alcanza a este nav (es la raiz del componente):
       sin esto, la lista de iconos mide lo que un icono y recorta las burbujas de los contadores */
    align-items: stretch;
    gap: 4px;
    padding: 10px 8px calc(10px + env(safe-area-inset-bottom));
    background: var(--surface);
    border-right: 1px solid var(--border-strong);
    transition: width 0.2s ease;
  }

  .side-toggle {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 44px;
    margin-left: auto;
    margin-right: auto;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .expanded .side-toggle { margin-right: 0; }
  .side-toggle:hover { color: var(--text); background: var(--surface-alt); }

  .side-groups {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    display: flex;
    flex-direction: column;
    gap: 6px;
    /* Sin barra de scroll (ocupa sitio y descentra los iconos): se desliza con el dedo o la rueda */
    scrollbar-width: none;
  }
  .side-groups::-webkit-scrollbar { display: none; }
  .side-group, .side-entries { display: flex; flex-direction: column; gap: 2px; }
  .side-group + .side-group { border-top: 1px solid var(--border); padding-top: 6px; }
  .side-group-btn { color: var(--text); font-weight: 600; }
  .side-group-btn.active { color: var(--accent); }
  .side-chevron { flex-shrink: 0; color: var(--text-muted); transition: transform 0.2s ease; }
  .side-group.open .side-chevron { transform: rotate(180deg); }
  /* Plegada (solo iconos): la flecha, pequeña debajo del icono del grupo */
  .staff-sidebar:not(.expanded) .side-group-btn { flex-direction: column; gap: 0; min-height: 52px; }
  .staff-sidebar:not(.expanded) .side-chevron { width: 12px; height: 12px; }
  /* Las entradas de un grupo abierto, un poco metidas cuando se ven los nombres */
  .expanded .side-entries .side-entry { padding-left: 20px; }

  .side-entry {
    position: relative;
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    min-height: 44px;
    padding: 0 12px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text-muted);
    font-family: inherit;
    font-size: 14.5px;
    text-align: left;
    text-decoration: none;
    cursor: pointer;
    white-space: nowrap;
  }
  .side-entry:hover { color: var(--text); background: var(--surface-alt); }
  .side-entry.current { color: var(--accent); background: var(--accent-soft); font-weight: 600; }
  .side-icon { position: relative; display: inline-flex; flex-shrink: 0; }
  .side-label { flex: 1; overflow: hidden; text-overflow: ellipsis; }
  .staff-sidebar:not(.expanded) .side-label { display: none; }
  .staff-sidebar:not(.expanded) .side-entry { justify-content: center; padding: 0; }

  .side-badge, .side-dot {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--accent);
    color: var(--bg);
    border-radius: 100px;
    font-weight: 700;
  }
  .side-badge { min-width: 20px; height: 20px; padding: 0 6px; font-size: 11.5px; }
  .side-dot { position: absolute; top: -7px; right: -10px; min-width: 16px; height: 16px; padding: 0 4px; font-size: 10px; }
  .side-badge.danger, .side-dot.danger { background: var(--danger); color: var(--on-danger); }

  .side-account { position: relative; border-top: 1px solid var(--border); padding-top: 6px; }
  .account-btn { color: var(--text); }
  .account-menu {
    position: absolute;
    left: calc(100% + 6px);
    bottom: 0;
    min-width: 240px;
    list-style: none;
    margin: 0;
    padding: 6px;
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: 10px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.25);
  }
  .who { padding: 8px 12px 6px; font-size: 13px; }
  .menu-item {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 10px 12px;
    border: none;
    border-radius: 6px;
    background: transparent;
    color: var(--text);
    font-family: inherit;
    font-size: 14.5px;
    text-align: left;
    cursor: pointer;
  }
  .menu-item:hover { background: var(--surface); }
  .menu-item.current { color: var(--accent); font-weight: 600; }
}

@media (min-width: 900px) and (orientation: landscape) and (prefers-reduced-motion: reduce) {
  .staff-sidebar, .side-chevron { transition: none; }
}
</style>
