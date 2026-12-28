<template>
  <!-- Por secciones: en pantalla ancha apaisada, la lista a la izquierda y la seccion elegida a la
       derecha; en movil y vertical, pestañas fijas arriba. Un solo "Guardar" para todo. -->
  <section class="settings-admin wide-head">
    <p class="muted">Configuración de la web y del panel. Los cambios de todas las secciones se guardan juntos.</p>

    <p v-if="loading" class="muted">Cargando…</p>
    <p v-if="loadError" class="muted" style="color: var(--danger)">{{ loadError }}</p>

    <template v-if="settings">
      <MobileTabs v-model="activeSection" :tabs="[...SECTIONS]" label="Secciones de la configuración" class="settings-tabs" />

      <div class="settings-layout">
        <nav class="settings-nav" aria-label="Secciones de la configuración">
          <button
            v-for="section in SECTIONS"
            :key="section.id"
            type="button"
            class="settings-nav-item"
            :class="{ active: activeSection === section.id }"
            :aria-current="activeSection === section.id ? 'true' : undefined"
            @click="activeSection = section.id"
          >
            <component :is="section.icon" :size="18" :stroke-width="1.8" aria-hidden="true" />
            <span>{{ section.label }}</span>
          </button>
        </nav>

        <!-- v-if y no v-show: los campos obligatorios de una seccion oculta no deben bloquear el envio -->
        <form class="card settings-form" @submit.prevent="submit">
          <header class="section-head">
            <h2>{{ current.label }}</h2>
            <p class="muted">{{ current.description }}</p>
          </header>

          <template v-if="activeSection === 'pedidos'">
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.staffOnlyOrders" type="checkbox" role="switch" />
                <span>Solo el personal puede crear pedidos</span>
              </label>
              <span class="muted">Los clientes seguirán viendo la carta y sus pedidos, pero no podrán añadir productos ni pedir desde la web.</span>
            </div>
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.orderQueueEnabled" type="checkbox" role="switch" />
                <span>Cola de pedidos activa</span>
              </label>
              <span class="muted">Desactivada, los pedidos se hacen y se pagan en caja en el mismo momento: desaparecen la sección «Cola» y el botón «Hacer pedido» (solo queda «Guardar y pagar»), y los clientes no pueden pedir desde la web. Para desactivarla, la cola tiene que estar vacía.</span>
            </div>
            <label class="field">
              <span class="field-label">Recargo por empaque (COP)</span>
              <input v-model.number="form.packagingFeeCents" class="short" type="number" min="0" max="100000" step="1" inputmode="numeric" required />
              <span class="muted">Se suma una vez a cada pedido para llevar: «Para llevar» en el local y recogida desde la web. En mesa o barra, no. 0 = sin recargo.</span>
            </label>
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.ticketPrintingEnabled" type="checkbox" role="switch" />
                <span>Imprimir tickets en la impresora térmica</span>
              </label>
              <span class="muted">Añade «Imprimir ticket» a los pedidos de la cola y del historial. Imprime desde la tablet Android con la app RawBT instalada y configurada con la IP de la impresora (puerto 9100).</span>
              <div class="test-print">
                <button class="button secondary" type="button" :disabled="testPrinting" @click="printTest">
                  <Printer :size="16" :stroke-width="1.8" aria-hidden="true" />
                  {{ testPrinting ? "Preparando…" : "Imprimir ticket de prueba" }}
                </button>
                <span v-if="testPrintNotice" class="muted" role="status">{{ testPrintNotice }}</span>
              </div>
            </div>
          </template>

          <template v-else-if="activeSection === 'fidelizacion'">
            <fieldset class="field">
              <legend class="field-label">Cómo se ganan los sellos</legend>
              <span class="muted">Al cerrar un pedido de un cliente identificado (entregado y, en mesa o barra, cobrado). El producto que se lleva gratis con el canje no cuenta.</span>
              <div class="stamps-modes">
                <label v-for="mode in STAMPS_MODE_OPTIONS" :key="mode.id" class="stamps-mode" :class="{ active: form.stampsMode === mode.id }">
                  <input v-model="form.stampsMode" type="radio" name="stamps-mode" :value="mode.id" />
                  <span class="stamps-mode-text">
                    <strong>{{ mode.label }}</strong>
                    <span class="muted">{{ mode.hint }}</span>
                  </span>
                </label>
              </div>
            </fieldset>
            <label v-if="form.stampsMode === 'PEDIDO'" class="field">
              <span class="field-label">Sellos por pedido</span>
              <input v-model.number="form.stampsPerOrder" class="short" type="number" min="1" max="10" step="1" inputmode="numeric" required />
              <span class="muted">Los mismos sellos tenga el pedido un producto o diez.</span>
            </label>
            <template v-else-if="form.stampsMode === 'PRODUCTO'">
              <label class="field">
                <span class="field-label">Sellos por producto</span>
                <input v-model.number="form.stampsPerItem" class="short" type="number" min="1" max="10" step="1" inputmode="numeric" required />
                <span class="muted">Por cada unidad: dos cafés suman el doble, sea cual sea su precio.</span>
              </label>
              <fieldset class="field">
                <legend class="field-label">Qué productos suman sellos</legend>
                <span class="muted">Solo los de las categorías marcadas de la carta; el resto del pedido no suma.</span>
                <p v-if="!menuCategories.length" class="muted">Cargando las categorías…</p>
                <div v-else class="stamps-categories">
                  <label v-for="cat in menuCategories" :key="cat.id" class="stamps-category" :class="{ active: form.stampsCategoryIds.includes(cat.id) }">
                    <input v-model="form.stampsCategoryIds" type="checkbox" class="visually-hidden" :value="cat.id" />
                    <Check v-if="form.stampsCategoryIds.includes(cat.id)" :size="15" :stroke-width="2.4" aria-hidden="true" />
                    {{ cat.name }}
                  </label>
                </div>
              </fieldset>
            </template>
            <label v-else class="field">
              <span class="field-label">Pesos por sello (COP)</span>
              <input v-model.number="form.stampsAmountCents" class="short" type="number" min="1000" max="1000000" step="1" inputmode="numeric" required />
              <span class="muted">Un sello por cada tantos pesos pagados en productos, ya con el canje y los descuentos restados y sin el recargo por empaque. Lo que sobra no se acumula para el siguiente pedido.</span>
            </label>
            <label class="field">
              <span class="field-label">Sellos para canjear</span>
              <input v-model.number="form.rewardThresholdStamps" class="short" type="number" min="1" max="50" step="1" inputmode="numeric" required />
              <span class="muted">Los que necesita un cliente para llevarse un producto gratis; al canjearlo se le restan. Con la tarjeta llena no suma más sellos (ni de pedidos ni de fotos) hasta que la canjea. Cambiarlo no toca los sellos que ya tienen los clientes ni los canjes ya hechos.</span>
            </label>
            <label class="field">
              <span class="field-label">Sellos por fotos, como máximo por tarjeta</span>
              <input v-model.number="form.maxPhotoStampsPerCard" class="short" type="number" min="0" :max="Number(form.rewardThresholdStamps) || 50" step="1" inputmode="numeric" placeholder="Sin tope" />
              <span class="muted">Cuántos sellos de una tarjeta pueden venir de fotos publicadas en la carta (una por producto y pedido). Pasado el tope, la foto se publica igual pero sin sello. 0: las fotos no dan sellos; vacío: sin tope.</span>
            </label>
            <label class="field">
              <span class="field-label">Producto de la recompensa</span>
              <input v-model="form.rewardText" class="reward-input" type="text" maxlength="60" list="reward-products" placeholder="un producto" />
              <datalist id="reward-products">
                <option v-for="item in menuItems" :key="item.id" :value="item.name" />
              </datalist>
              <span class="muted">
                Lo que se lleva gratis al completar la tarjeta; se le enseña al cliente en su cuenta.
                <template v-if="rewardMatch">Es un producto de la carta: el canje solo se puede aplicar a ese producto del pedido.</template>
                <template v-else-if="form.rewardText.trim()">Se lee tal cual («¡Tienes {{ form.rewardText.trim() }} gratis!») y el canje vale para cualquier producto que elija la barra.</template>
                <template v-else>Vacío: «un producto», el que elija la barra. Elige un producto de la lista para que el canje solo valga para ese, o escribe lo que quieras («un café a elegir»).</template>
              </span>
            </label>
          </template>

          <template v-else-if="activeSection === 'local'">
            <label class="field">
              <span class="field-label">Dirección</span>
              <textarea v-model="form.address" rows="2" placeholder="Calle 00 # 00-00&#10;Barrio, Ciudad"></textarea>
            </label>
            <label class="field">
              <span class="field-label">Enlace «Cómo llegar» (Google Maps u otro)</span>
              <input v-model="form.addressMapUrl" type="url" placeholder="https://maps.google.com/…" />
              <span class="muted">Vacío = no se muestra ese enlace.</span>
            </label>
            <label class="field">
              <span class="field-label">Enlace para dejar una reseña en Google</span>
              <input v-model="form.googleReviewUrl" type="url" placeholder="https://g.page/r/…/review" />
              <span class="muted">
                En Google Business Profile, «Pedir reseñas» (o «Compartir formulario de reseñas»). Con él, en «Mi cuenta» el cliente ve, junto a su opinión sobre el local, un apartado con el logo de Google que le invita a valorarnos allí (buena o mala), y en cada pedido ya valorado, un enlace para compartirla también en Google. Vacío = no se muestra.
              </span>
            </label>
            <div class="field-row">
              <label class="field">
                <span class="field-label">Wifi para clientes: nombre de la red</span>
                <input v-model="form.wifiSsid" type="text" maxlength="32" autocomplete="off" placeholder="Nombre exacto, como sale en el móvil" />
              </label>
              <label class="field">
                <span class="field-label">Contraseña del wifi</span>
                <input v-model="form.wifiPassword" type="text" maxlength="63" autocomplete="off" spellcheck="false" />
              </label>
            </div>
            <span class="muted wifi-help">
              Con ellos, el botón «QR» de la barra inferior del panel enseña el QR para conectarse al wifi (y la
              contraseña escrita, para portátiles). Solo los ve el personal. Vacío = sin QR de wifi.
            </span>
            <div class="field">
              <span class="field-label">Horario</span>
              <span class="muted">Los clientes solo pueden elegir recogida dentro de este horario. El pie de página lo muestra agrupando los días iguales.</span>
              <div v-for="day in form.openingHours" :key="day.weekday" class="schedule-row">
                <label class="day-toggle">
                  <input v-model="day.isOpen" type="checkbox" role="switch" />
                  <span>{{ WEEKDAY_NAMES[day.weekday] }}</span>
                </label>
                <template v-if="day.isOpen">
                  <input v-model="day.open" type="time" required :aria-label="`${WEEKDAY_NAMES[day.weekday]}: abre`" />
                  <input v-model="day.close" type="time" required :aria-label="`${WEEKDAY_NAMES[day.weekday]}: cierra`" />
                </template>
                <span v-else class="muted closed-label">Cerrado</span>
              </div>
            </div>
          </template>

          <template v-else-if="activeSection === 'contacto'">
            <label class="field">
              <span class="field-label">Teléfono</span>
              <input v-model="form.phone" type="tel" placeholder="+57 300 000 0000" />
            </label>
            <label class="field">
              <span class="field-label">Email de contacto</span>
              <input v-model="form.email" type="email" placeholder="hola@laquinta.example" />
            </label>
            <div class="field">
              <span class="field-label">Redes sociales</span>
              <span class="muted">Vacío = no se muestra ese icono.</span>
              <div v-for="social in SOCIAL_FIELDS" :key="social.key" class="social-row">
                <span class="social-label">{{ social.label }}</span>
                <input v-model="form[social.key]" type="url" :placeholder="social.placeholder" :aria-label="social.label" />
                <button
                  class="button secondary delete"
                  type="button"
                  :disabled="!form[social.key]"
                  @click="form[social.key] = ''"
                >
                  <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
                  Borrar
                </button>
              </div>
            </div>
          </template>

          <template v-else-if="activeSection === 'privacidad'">
            <label class="field">
              <span class="field-label">Razón social o nombre del titular</span>
              <input v-model="form.legalName" type="text" />
            </label>
            <label class="field">
              <span class="field-label">NIT o cédula</span>
              <input v-model="form.taxId" type="text" />
            </label>
            <label class="field">
              <span class="field-label">Email para solicitudes sobre datos</span>
              <input v-model="form.privacyEmail" type="email" placeholder="Si está vacío, el email de contacto" />
            </label>
          </template>

          <template v-else-if="activeSection === 'carta'">
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.menuPhotosEnabled" type="checkbox" role="switch" />
                <span>Mostrar las fotos de los productos</span>
              </label>
              <span class="muted">Desactivadas, cada producto de la carta muestra su descripción en lugar de la foto (los que no tienen descripción, solo el nombre y el precio). Las fotos no se borran.</span>
            </div>
            <label class="field">
              <span class="field-label">Formato de los precios</span>
              <select v-model="form.menuPriceFormat">
                <option value="ABREVIADO">Abreviado: 5,5k</option>
                <option value="SIN_SIMBOLO">Sin símbolo: 5.500</option>
                <option value="NORMAL">Normal: $ 5.500</option>
              </select>
              <span class="muted">En la carta y en la ficha de cada producto. El carrito, los pedidos y los tickets siempre llevan el precio completo.</span>
            </label>
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.homeInstagramEnabled" type="checkbox" role="switch" />
                <span>Mostrar la última publicación de Instagram</span>
              </label>
              <select v-if="form.homeInstagramEnabled" v-model="form.homeInstagramPosition" aria-label="Posición de la publicación de Instagram">
                <option value="CARRUSEL">En el carrusel de arriba, la última</option>
                <option value="ARRIBA">Entre el carrusel y la carta</option>
                <option value="FINAL">Al final de la carta</option>
              </select>
              <span class="muted">De la cuenta conectada en «Redes sociales» (sin las historias). Se actualiza sola cada media hora y al publicar desde el panel. Si pasan 7 días sin poder leer la cuenta, deja de salir hasta que se reconecte.</span>
            </div>
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.christmasEnabled" type="checkbox" role="switch" />
                <span>Decoración de Navidad</span>
              </label>
              <span class="muted">Guirnalda de luces en la cabecera (también en este panel) y nieve en el carrusel; en Año Nuevo (31 de diciembre y 1 de enero), también fuegos artificiales al entrar en la portada. Sale sola del 1 de diciembre al festivo de Reyes; el resto del año no se ve aunque esté activada.</span>
            </div>
          </template>

          <!-- Pluses del sueldo: el sueldo de cada mes es lo de las horas (tarifa de cada cuenta en
               «Personal») mas estos tres pluses de cantidad fija, cada uno con su tope -->
          <template v-else-if="activeSection === 'sueldos'">
            <p v-if="staff?.shared" class="muted">Para ver y cambiar los pluses del sueldo entra con tu propia cuenta, no con una compartida.</p>
            <p v-else-if="!payroll" class="muted">{{ payrollError ? "No se pudo cargar la configuración de los sueldos." : "Cargando…" }}</p>
            <template v-else>
              <fieldset class="field">
                <legend class="field-label">Plus de habilidades</legend>
                <span class="muted">Se gana entero solo si tiene marcadas todas las habilidades de la lista (en «Personal»); con una que falte, nada.</span>
                <div class="bonus-row">
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.skillsBonusCents" type="number" min="0" step="1" inputmode="numeric" placeholder="0" aria-label="Plus de habilidades" /></label>
                </div>
                <ul class="skills-list">
                  <li v-for="(skill, i) in payForm.skills" :key="skill.key">
                    <input v-model="skill.name" type="text" maxlength="80" required :aria-label="`Habilidad ${i + 1}`" />
                    <button class="icon-button" type="button" :title="`Quitar «${skill.name}»`" :aria-label="`Quitar «${skill.name}»`" @click="payForm.skills.splice(i, 1)">
                      <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
                    </button>
                  </li>
                </ul>
                <button class="button secondary add-skill" type="button" @click="addSkill">
                  <Plus :size="16" :stroke-width="1.8" aria-hidden="true" /> Añadir habilidad
                </button>
                <span class="muted">Al añadir una, quien ya tenía todas deja de cobrar este plus hasta que se la marques.</span>
              </fieldset>

              <fieldset class="field">
                <legend class="field-label">Plus de antigüedad</legend>
                <span class="muted">Suma una cantidad por cada mes cumplido desde la fecha de ingreso, hasta el tope.</span>
                <div class="bonus-row">
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.seniorityBonusPerMonthCents" type="number" min="0" step="1" inputmode="numeric" placeholder="0" aria-label="Por mes" /></label>
                  <span class="muted">por mes</span>
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.seniorityBonusCapCents" type="number" min="0" step="1" inputmode="numeric" placeholder="Sin tope" aria-label="Tope" /></label>
                  <span class="muted">tope</span>
                </div>
              </fieldset>

              <fieldset class="field">
                <legend class="field-label">Plus de objetivos</legend>
                <span class="muted">Suma una cantidad por cada periodo de caja (de un cierre al siguiente) en el que tuvo turno y las ventas cobradas, sin propinas, llegaron al objetivo. Un periodo de varios días cuenta una vez.</span>
                <div class="bonus-row">
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.dailyGoalCents" type="number" min="1" step="1" inputmode="numeric" required aria-label="Objetivo de ventas" /></label>
                  <span class="muted">objetivo</span>
                </div>
                <div class="bonus-row">
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.goalBonusPerPeriodCents" type="number" min="0" step="1" inputmode="numeric" placeholder="0" aria-label="Por periodo" /></label>
                  <span class="muted">por periodo</span>
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.goalBonusCapCents" type="number" min="0" step="1" inputmode="numeric" placeholder="Sin tope" aria-label="Tope" /></label>
                  <span class="muted">tope</span>
                </div>
              </fieldset>

              <fieldset class="field">
                <legend class="field-label">Bonus por fotos y vídeos</legend>
                <span class="muted">Por cada foto o vídeo de un producto que suba alguien del personal y gestión apruebe, en el mes en que se aprueba (aunque después se retire de la carta).</span>
                <div class="bonus-row">
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.mediaBonusPerItemCents" type="number" min="0" step="1" inputmode="numeric" placeholder="0" aria-label="Por foto o vídeo" /></label>
                  <span class="muted">por foto o vídeo</span>
                  <label class="money"><span aria-hidden="true">$</span><input v-model="payForm.mediaBonusCapCents" type="number" min="0" step="1" inputmode="numeric" placeholder="Sin tope" aria-label="Tope" /></label>
                  <span class="muted">tope</span>
                </div>
              </fieldset>
            </template>
          </template>

          <template v-else-if="activeSection === 'panel'">
            <div class="field">
              <label class="toggle-row">
                <input v-model="form.showInactiveStaff" type="checkbox" role="switch" />
                <span>Mostrar cuentas de staff desactivadas en el listado</span>
              </label>
              <span class="muted">En la sección «Personal». Ocultas, para reactivar una cuenta hay que volver a marcar esta opción.</span>
            </div>
            <label class="field">
              <span class="field-label">Cambio a euros (COP por 1 €)</span>
              <input v-model.number="form.copPerEur" class="short" type="number" min="1000" max="20000" step="1" inputmode="numeric" required />
              <span class="muted">Solo como referencia: en «Precios» (Subida y Tarifas) cada precio enseña al lado su valor aproximado en euros. No cambia nada de lo que se cobra.</span>
            </label>
          </template>

          <footer class="form-actions">
            <button class="button" type="submit" :disabled="saving">{{ saving ? "Guardando…" : "Guardar cambios" }}</button>
            <span v-if="saved" class="muted saved" role="status">Guardado ✓</span>
          </footer>
          <p v-if="formError" class="muted" style="color: var(--danger); margin: 0" role="alert">{{ formError }}</p>
        </form>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { BookOpen, Check, ClipboardList, Contact, MapPin, PanelsTopLeft, Plus, Printer, ShieldCheck, Stamp, Trash2, Wallet } from "lucide-vue-next";
import { gql } from "graphql-tag";
import { useStaffAuth } from "~/composables/useAuth";
import type { HomeInstagramPosition } from "~/composables/useLatestInstagram";
import MobileTabs from "~/components/MobileTabs.vue";
import {
  SITE_SETTINGS_QUERY,
  WIFI_SETTINGS_QUERY,
  type WifiSettings,
  UPDATE_SITE_SETTINGS,
  type OpeningHours,
  type SiteSettings,
  type StampsMode,
} from "~/composables/useSiteSettings";

const SECTIONS = [
  { id: "pedidos", label: "Pedidos", icon: ClipboardList, description: "Quién puede pedir, la cola, el recargo para llevar y los tickets." },
  { id: "carta", label: "Carta", icon: BookOpen, description: "Cómo se ve la carta pública de la web." },
  { id: "fidelizacion", label: "Fidelización", icon: Stamp, description: "La tarjeta de sellos de los clientes." },
  { id: "local", label: "Local", icon: MapPin, description: "Dirección y horario (salen en el pie de página y limitan las horas de recogida) y el enlace de reseñas en Google." },
  { id: "contacto", label: "Contacto", icon: Contact, description: "Teléfono, email y redes sociales del pie de página." },
  { id: "privacidad", label: "Privacidad", icon: ShieldCheck, description: "Responsable del tratamiento de datos: aparece en la política de privacidad, y la ley exige identificarlo." },
  { id: "sueldos", label: "Sueldos", icon: Wallet, description: "Pluses que se suman al sueldo por horas: habilidades, antigüedad, objetivos y fotos o vídeos de la carta." },
  { id: "panel", label: "Panel", icon: PanelsTopLeft, description: "Opciones del panel del personal y el cambio a euros de «Precios»." },
] as const;
type SectionId = (typeof SECTIONS)[number]["id"];
const activeSection = ref<SectionId>("pedidos");
const current = computed(() => SECTIONS.find((s) => s.id === activeSection.value) ?? SECTIONS[0]);

const STAMPS_MODE_OPTIONS: { id: StampsMode; label: string; hint: string }[] = [
  { id: "PEDIDO", label: "Por pedido", hint: "Unos sellos fijos por cada pedido." },
  { id: "PRODUCTO", label: "Por producto", hint: "Por cada producto del pedido." },
  { id: "IMPORTE", label: "Por importe", hint: "Uno por cada tantos pesos gastados." },
];

// Ticket de prueba: funciona aunque la impresion de tickets este desactivada, para probar antes.
const { printTestTicket } = useTicketPrinter();
const testPrinting = ref(false);
const testPrintNotice = ref("");
async function printTest() {
  testPrinting.value = true;
  try {
    testPrintNotice.value =
      (await printTestTicket()) ?? "Enviado a RawBT. Si no sale nada, revisa en RawBT la IP de la impresora (puerto 9100).";
  } finally {
    testPrinting.value = false;
  }
}

const WEEKDAY_NAMES = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

// Siempre los 7 dias en el formulario. Un dia cerrado no guarda horas en la API: si se
// reabre, se le proponen las del dia abierto anterior (lo mas habitual), editables.
function openingHoursForm(hours: OpeningHours[]) {
  let previous = { open: "08:00", close: "18:00" };
  return [1, 2, 3, 4, 5, 6, 7].map((weekday) => {
    const day = hours.find((h) => h.weekday === weekday);
    if (day) previous = day;
    return { weekday, isOpen: !!day, open: (day ?? previous).open, close: (day ?? previous).close };
  });
}

const SOCIAL_FIELDS = [
  { key: "socialInstagram" as const, label: "Instagram", placeholder: "https://instagram.com/…" },
  { key: "socialFacebook" as const, label: "Facebook", placeholder: "https://facebook.com/…" },
  { key: "socialTiktok" as const, label: "TikTok", placeholder: "https://tiktok.com/@…" },
  { key: "socialWhatsapp" as const, label: "WhatsApp", placeholder: "https://wa.me/57300…" },
];

const { result, loading, error, refetch } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
// La carta: categorias que suman sellos (modo por producto) y producto de la recompensa.
const { result: menuResult } = useQuery<{ menu: { id: string; name: string; items: { id: string; name: string }[] }[] }>(
  gql`query StampsMenuCategories { menu { id name items(includeUnavailable: true) { id name } } }`
);
const menuCategories = computed(() => menuResult.value?.menu ?? []);
const menuItems = computed(() => menuCategories.value.flatMap((c) => c.items));
// Recompensa: si el texto es el nombre de un producto de la carta, queda vinculada a ese producto.
const rewardMatch = computed(() => {
  const text = form.rewardText.trim().toLocaleLowerCase("es");
  return text ? (menuItems.value.find((i) => i.name.trim().toLocaleLowerCase("es") === text) ?? null) : null;
});
const settings = computed(() => result.value?.siteSettings ?? null);
// Wifi: consulta aparte, solo para el personal (no va en la configuracion publica).
const { result: wifiResult, refetch: refetchWifi } = useQuery<{ wifiSettings: WifiSettings }>(WIFI_SETTINGS_QUERY);
const wifi = computed(() => wifiResult.value?.wifiSettings ?? null);
const loadError = computed(() => (error.value ? "No se pudo cargar la configuración." : ""));

function emptyForm() {
  return {
    address: "",
    addressMapUrl: "",
    googleReviewUrl: "",
    wifiSsid: "",
    wifiPassword: "",
    openingHours: openingHoursForm([]),
    phone: "",
    email: "",
    socialInstagram: "",
    socialFacebook: "",
    socialTiktok: "",
    socialWhatsapp: "",
    legalName: "",
    taxId: "",
    privacyEmail: "",
    staffOnlyOrders: false,
    orderQueueEnabled: true,
    showInactiveStaff: true,
    menuPhotosEnabled: true,
    homeInstagramEnabled: false,
    homeInstagramPosition: "FINAL" as HomeInstagramPosition,
    christmasEnabled: true,
    menuPriceFormat: "ABREVIADO" as "NORMAL" | "SIN_SIMBOLO" | "ABREVIADO",
    packagingFeeCents: 0 as number | "",
    copPerEur: 3800 as number | "",
    ticketPrintingEnabled: false,
    rewardThresholdStamps: 10 as number | "",
    rewardText: "",
    maxPhotoStampsPerCard: "" as number | "",
    stampsMode: "PRODUCTO" as StampsMode,
    stampsPerOrder: 1 as number | "",
    stampsPerItem: 1 as number | "",
    stampsCategoryIds: [] as string[],
    stampsAmountCents: 10000 as number | "",
  };
}

const form = reactive(emptyForm());

// Wifi: se rellena al llegar (va aparte de la configuracion publica).
watch(
  wifi,
  (val) => {
    if (val) Object.assign(form, { wifiSsid: val.ssid ?? "", wifiPassword: val.password ?? "" });
  },
  { immediate: true }
);

// Rellena el formulario en cuanto llegan los datos (y si se recargan tras guardar).
watch(
  settings,
  (val) => {
    if (!val) return;
    Object.assign(form, {
      address: val.address ?? "",
      addressMapUrl: val.addressMapUrl ?? "",
      googleReviewUrl: val.googleReviewUrl ?? "",
      openingHours: openingHoursForm(val.openingHours),
      phone: val.phone ?? "",
      email: val.email ?? "",
      socialInstagram: val.socialInstagram ?? "",
      socialFacebook: val.socialFacebook ?? "",
      socialTiktok: val.socialTiktok ?? "",
      socialWhatsapp: val.socialWhatsapp ?? "",
      legalName: val.legalName ?? "",
      taxId: val.taxId ?? "",
      privacyEmail: val.privacyEmail ?? "",
      staffOnlyOrders: val.staffOnlyOrders,
      orderQueueEnabled: val.orderQueueEnabled,
      showInactiveStaff: val.showInactiveStaff,
      menuPhotosEnabled: val.menuPhotosEnabled,
      menuPriceFormat: val.menuPriceFormat,
      homeInstagramEnabled: val.homeInstagramEnabled,
      homeInstagramPosition: val.homeInstagramPosition,
      christmasEnabled: val.christmasEnabled,
      packagingFeeCents: val.packagingFeeCents,
      copPerEur: val.copPerEur,
      ticketPrintingEnabled: val.ticketPrintingEnabled,
      rewardThresholdStamps: val.rewardThresholdStamps,
      rewardText: val.rewardMenuItemName ?? val.rewardText ?? "",
      maxPhotoStampsPerCard: val.maxPhotoStampsPerCard ?? "",
      stampsMode: val.stampsMode,
      stampsPerOrder: val.stampsPerOrder,
      stampsPerItem: val.stampsPerItem,
      // Sin elegir nunca (null): cuentan todas, asi que salen todas marcadas
      stampsCategoryIds: val.stampsCategoryIds ? [...val.stampsCategoryIds] : menuCategories.value.map((c) => c.id),
      stampsAmountCents: val.stampsAmountCents,
    });
  },
  { immediate: true }
);

// Si la carta llega despues que la configuracion y nunca se eligieron categorias (cuentan todas),
// se marcan todas al llegar.
watch(menuCategories, (cats) => {
  if (cats.length && settings.value && !settings.value.stampsCategoryIds && !form.stampsCategoryIds.length) {
    form.stampsCategoryIds = cats.map((c) => c.id);
  }
});

// ---------- Pluses del sueldo (consulta aparte, solo gestion con su propia cuenta) ----------
interface PayrollSettings {
  skills: { id: string; name: string }[];
  skillsBonusCents: number;
  seniorityBonusPerMonthCents: number;
  seniorityBonusCapCents: number | null;
  dailyGoalCents: number;
  goalBonusPerPeriodCents: number;
  goalBonusCapCents: number | null;
  mediaBonusPerItemCents: number;
  mediaBonusCapCents: number | null;
}
const PAYROLL_FIELDS = `
  skills { id name }
  skillsBonusCents
  seniorityBonusPerMonthCents
  seniorityBonusCapCents
  dailyGoalCents
  goalBonusPerPeriodCents
  goalBonusCapCents
  mediaBonusPerItemCents
  mediaBonusCapCents
`;
const PAYROLL_SETTINGS_QUERY = gql`query PayrollSettings { payrollSettings { ${PAYROLL_FIELDS} } }`;
const UPDATE_PAYROLL_SETTINGS = gql`
  mutation UpdatePayrollSettings($input: PayrollSettingsInput!) { updatePayrollSettings(input: $input) { ${PAYROLL_FIELDS} } }
`;

const { staff } = useStaffAuth();
const { result: payrollResult, error: payrollError, refetch: refetchPayroll } = useQuery<{ payrollSettings: PayrollSettings }>(
  PAYROLL_SETTINGS_QUERY,
  null,
  () => ({ enabled: !!staff.value && !staff.value.shared })
);
const payroll = computed(() => payrollResult.value?.payrollSettings ?? null);

let skillKey = 0;
const payForm = reactive({
  skills: [] as { key: number; id: string | null; name: string }[],
  skillsBonusCents: "" as number | "",
  seniorityBonusPerMonthCents: "" as number | "",
  seniorityBonusCapCents: "" as number | "",
  dailyGoalCents: "" as number | "",
  goalBonusPerPeriodCents: "" as number | "",
  goalBonusCapCents: "" as number | "",
  mediaBonusPerItemCents: "" as number | "",
  mediaBonusCapCents: "" as number | "",
});
watch(
  payroll,
  (val) => {
    if (!val) return;
    Object.assign(payForm, {
      skills: val.skills.map((s) => ({ key: ++skillKey, id: s.id, name: s.name })),
      skillsBonusCents: val.skillsBonusCents || "",
      seniorityBonusPerMonthCents: val.seniorityBonusPerMonthCents || "",
      seniorityBonusCapCents: val.seniorityBonusCapCents ?? "",
      dailyGoalCents: val.dailyGoalCents,
      goalBonusPerPeriodCents: val.goalBonusPerPeriodCents || "",
      goalBonusCapCents: val.goalBonusCapCents ?? "",
      mediaBonusPerItemCents: val.mediaBonusPerItemCents || "",
      mediaBonusCapCents: val.mediaBonusCapCents ?? "",
    });
  },
  { immediate: true }
);

function addSkill() {
  payForm.skills.push({ key: ++skillKey, id: null, name: "" });
}

/** Lo que se envia de los pluses. Lanza un error legible si algo no vale. */
function payrollInput() {
  const money = (value: number | "", label: string, empty: number | null) => {
    if (value === "" || value == null) return empty;
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0) throw new Error(`${label}: escribe un importe en pesos, sin decimales`);
    return n;
  };
  return {
    skills: payForm.skills.map((s) => ({ id: s.id, name: s.name.trim() })),
    skillsBonusCents: money(payForm.skillsBonusCents, "Plus de habilidades", 0),
    seniorityBonusPerMonthCents: money(payForm.seniorityBonusPerMonthCents, "Plus de antigüedad", 0),
    seniorityBonusCapCents: money(payForm.seniorityBonusCapCents, "Tope de antigüedad", null),
    dailyGoalCents: money(payForm.dailyGoalCents, "Objetivo de ventas", null),
    goalBonusPerPeriodCents: money(payForm.goalBonusPerPeriodCents, "Plus de objetivos", 0),
    goalBonusCapCents: money(payForm.goalBonusCapCents, "Tope de objetivos", null),
    mediaBonusPerItemCents: money(payForm.mediaBonusPerItemCents, "Bonus por foto o vídeo", 0),
    mediaBonusCapCents: money(payForm.mediaBonusCapCents, "Tope de fotos y vídeos", null),
  };
}

const saving = ref(false);
const formError = ref("");
const saved = ref(false);
let savedTimeout: ReturnType<typeof setTimeout> | null = null;

/**
 * Categorias que suman sellos, para guardar. Sin enviar (se queda lo guardado) si no se han podido
 * cargar las de la carta, o si no hay ninguna marcada fuera del modo por producto (donde no cuentan).
 */
function stampsCategoryIdsInput() {
  if (!menuCategories.value.length) return undefined;
  const ids = form.stampsCategoryIds.filter((id) => menuCategories.value.some((c) => c.id === id));
  return ids.length || form.stampsMode === "PRODUCTO" ? ids : undefined;
}

async function submit() {
  formError.value = "";
  saved.value = false;
  // Sin el nombre de la red no se puede hacer el QR del wifi (solo con la contraseña no vale).
  if (form.wifiPassword && !form.wifiSsid.trim()) {
    formError.value = "Falta el nombre de la red del wifi: sin él no se puede hacer su QR.";
    return;
  }
  saving.value = true;
  try {
    // Los pluses primero: si algo no vale, no se guarda nada a medias.
    const payrollPayload = payroll.value ? payrollInput() : null;
    const { mutate } = useMutation(UPDATE_SITE_SETTINGS);
    await mutate({
      input: {
        address: form.address.trim() || null,
        addressMapUrl: form.addressMapUrl.trim() || null,
        googleReviewUrl: form.googleReviewUrl.trim() || null,
        // Solo si ya se habian cargado: si no, se borrarian los guardados.
        ...(wifi.value ? { wifiSsid: form.wifiSsid.trim() || null, wifiPassword: form.wifiPassword || null } : {}),
        openingHours: form.openingHours
          .filter((d) => d.isOpen)
          .map(({ weekday, open, close }) => ({ weekday, open, close })),
        phone: form.phone.trim() || null,
        email: form.email.trim() || null,
        socialInstagram: form.socialInstagram.trim() || null,
        socialFacebook: form.socialFacebook.trim() || null,
        socialTiktok: form.socialTiktok.trim() || null,
        socialWhatsapp: form.socialWhatsapp.trim() || null,
        legalName: form.legalName.trim() || null,
        taxId: form.taxId.trim() || null,
        privacyEmail: form.privacyEmail.trim() || null,
        staffOnlyOrders: form.staffOnlyOrders,
        orderQueueEnabled: form.orderQueueEnabled,
        showInactiveStaff: form.showInactiveStaff,
        menuPhotosEnabled: form.menuPhotosEnabled,
        menuPriceFormat: form.menuPriceFormat,
        homeInstagramEnabled: form.homeInstagramEnabled,
        homeInstagramPosition: form.homeInstagramPosition,
        christmasEnabled: form.christmasEnabled,
        packagingFeeCents: Math.round(Number(form.packagingFeeCents) || 0),
        copPerEur: Math.round(Number(form.copPerEur) || 0),
        ticketPrintingEnabled: form.ticketPrintingEnabled,
        rewardThresholdStamps: Math.round(Number(form.rewardThresholdStamps) || 0),
        rewardMenuItemId: rewardMatch.value?.id ?? null,
        rewardText: rewardMatch.value ? null : form.rewardText.trim() || null,
        maxPhotoStampsPerCard: form.maxPhotoStampsPerCard === "" ? null : Math.round(Number(form.maxPhotoStampsPerCard)),
        stampsMode: form.stampsMode,
        stampsPerOrder: Math.round(Number(form.stampsPerOrder) || 0),
        stampsPerItem: Math.round(Number(form.stampsPerItem) || 0),
        stampsCategoryIds: stampsCategoryIdsInput(),
        stampsAmountCents: Math.round(Number(form.stampsAmountCents) || 0),
      },
    });
    if (payrollPayload) await useMutation(UPDATE_PAYROLL_SETTINGS).mutate({ input: payrollPayload });
    await refetch();
    // La portada, si ya se habia abierto en esta sesion, la vuelve a pedir con lo recien guardado.
    useNuxtApp().$apollo.defaultClient.cache.evict({ id: "ROOT_QUERY", fieldName: "latestInstagramPost" });
    if (wifi.value) await refetchWifi();
    if (payrollPayload) await refetchPayroll();
    saved.value = true;
    if (savedTimeout) clearTimeout(savedTimeout);
    savedTimeout = setTimeout(() => (saved.value = false), 2000);
  } catch (err: any) {
    formError.value = err?.message ?? "No se pudo guardar";
  } finally {
    saving.value = false;
  }
}

onBeforeUnmount(() => {
  if (savedTimeout) clearTimeout(savedTimeout);
});
</script>

<style scoped>
.settings-tabs { margin-bottom: 16px; }
.settings-layout { display: flex; flex-direction: column; gap: 16px; margin-top: 12px; }
.settings-nav { display: none; }
.settings-form { display: flex; flex-direction: column; gap: 18px; max-width: 560px; min-width: 0; }

@media (min-width: 1000px) and (orientation: landscape) {
  .settings-layout { display: grid; grid-template-columns: 220px minmax(0, 640px); gap: 24px; align-items: start; }
  .settings-form { max-width: none; }
  .settings-nav { display: flex; flex-direction: column; gap: 2px; position: sticky; top: 96px; }
}
.settings-nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border: none;
  border-radius: 8px;
  background: none;
  color: var(--text-muted);
  font: inherit;
  font-size: 15px;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.settings-nav-item:hover { background: var(--surface-alt); color: var(--text); }
.settings-nav-item.active { background: var(--surface-alt); color: var(--accent-strong); }
.settings-nav-item:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

.section-head { display: flex; flex-direction: column; gap: 4px; padding-bottom: 14px; border-bottom: 1px solid var(--border); }
.section-head h2 { margin: 0; font-family: var(--font-futura-text); font-size: 20px; }
.section-head p { margin: 0; font-size: 14px; }

.field { display: flex; flex-direction: column; gap: 6px; }
.field-label { font-size: 14px; font-weight: 600; }
/* Dos campos en la misma fila (wifi: red y contraseña); en el movil, uno debajo del otro */
.field-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
.wifi-help { margin-top: -6px; }
.field .muted { font-size: 13.5px; }
.test-print { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-top: 4px; }
.test-print .button { display: inline-flex; align-items: center; gap: 8px; }
.toggle-row { display: flex; align-items: flex-start; gap: 10px; font-size: 15px; font-weight: 600; cursor: pointer; }
.toggle-row input { margin: 0; flex-shrink: 0; }
input.short { max-width: 12rem; }
fieldset.field { margin: 0; padding: 0; border: none; min-width: 0; }
fieldset.field legend { padding: 0; margin-bottom: 6px; }
.stamps-modes { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 8px; margin-top: 4px; }
.stamps-mode {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--field-border);
  border-radius: 10px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.stamps-mode.active { border-color: var(--accent-strong); background: var(--surface-alt); }
.stamps-mode input { width: auto; margin: 3px 0 0; flex-shrink: 0; accent-color: var(--accent-strong); }
.stamps-mode-text { display: flex; flex-direction: column; gap: 2px; font-size: 14px; }
.stamps-mode-text .muted { font-size: 13px; }
input.reward-input { max-width: 24rem; }
.stamps-categories { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.stamps-category {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 14px;
  border: 1px solid var(--field-border);
  border-radius: 999px;
  font-size: 14px;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }
.stamps-category:hover { border-color: var(--border-strong); }
.stamps-category.active { border-color: var(--accent); background: var(--accent-soft); color: var(--on-accent-soft); font-weight: 600; }
.stamps-category:has(input:focus-visible) { outline: 2px solid var(--accent); outline-offset: 2px; }

.schedule-row, .social-row {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 8px;
  align-items: center;
}
/* minmax(0, …) + min-width: 0: los input type="time" tienen un ancho minimo intrinseco que,
   si no, desborda la tarjeta en pantallas de movil. */
.schedule-row { grid-template-columns: minmax(0, 7rem) minmax(0, 1fr) minmax(0, 1fr); }
.schedule-row input[type="time"] { min-width: 0; padding: 8px; }
.day-toggle { display: flex; align-items: center; justify-content: flex-start; gap: 8px; font-size: 14px; font-weight: 600; }
.day-toggle input { margin: 0; }
.closed-label { grid-column: span 2; }
.social-row { grid-template-columns: 90px minmax(0, 1fr) auto; }
.social-label { font-size: 13px; font-weight: 600; color: var(--text); }

.form-actions { display: flex; align-items: center; gap: 12px; padding-top: 14px; border-top: 1px solid var(--border); }

/* Pluses: importe y tope en la misma fila, para no alargar la seccion en la tablet */
.bonus-row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; }
/* .money (el "$" dentro del campo): en main.css; aqui solo su ancho */
.money { width: 11rem; }
.skills-list { list-style: none; margin: 4px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 6px 10px; }
.skills-list li { display: flex; align-items: center; gap: 4px; }
.skills-list input { padding: 8px 10px; }
.icon-button { display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; flex-shrink: 0; border: none; border-radius: 8px; background: none; color: var(--text-muted); cursor: pointer; }
.icon-button:hover { background: var(--surface-alt); color: var(--danger); }
.add-skill { display: inline-flex; align-items: center; gap: 6px; align-self: flex-start; }
.saved { color: var(--accent-strong); }

textarea, input[type="text"], input[type="url"], input[type="tel"], input[type="email"], input[type="time"], input[type="number"] {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}
</style>
