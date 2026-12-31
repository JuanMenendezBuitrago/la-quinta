<template>
  <main class="container page-staff">
    <template v-if="!staff">
      <header class="account-hero login-hero">
        <h1>Panel de personal</h1>
      </header>
      <StaffLogin />
    </template>

    <template v-else>
      <!-- En las secciones que usan mas ancho que la pagina (cola, caja), el titulo se alinea con ellas -->
      <header
        class="account-hero staff-hero"
        :class="{ 'staff-hero--queue': activeTab === 'cola', 'wide-head': WIDE_SECTIONS.includes(activeTab) }"
      >
        <div>
          <p class="eyebrow">Panel de personal</p>
          <h1>{{ sectionLabel }}</h1>
        </div>
        <div v-if="activeTab === 'cola'" class="staff-who">
          <button
            v-if="notificationPermission === 'default'"
            class="button secondary notif-button"
            type="button"
            @click="requestNotificationPermission"
          >
            <Bell :size="16" :stroke-width="1.8" />
            Activar notificaciones
          </button>
          <!-- Con permiso: la pastilla es un interruptor (silencia los avisos en este dispositivo) -->
          <button
            v-else-if="notificationPermission === 'granted'"
            type="button"
            class="notif-status notif-toggle"
            :class="{ 'notif-status--muted': notificationsMuted }"
            :aria-pressed="!notificationsMuted"
            :title="notificationsMuted ? 'Pulsa para volver a activarlas' : 'Pulsa para desactivarlas en este dispositivo'"
            @click="toggleNotificationsMuted"
          >
            <BellOff v-if="notificationsMuted" :size="14" :stroke-width="1.8" />
            <BellRing v-else :size="14" :stroke-width="1.8" />
            {{ notificationsMuted ? "Notificaciones desactivadas" : "Notificaciones activadas" }}
          </button>
          <span
            v-else-if="notificationPermission === 'denied'"
            class="notif-status notif-status--off"
            title="Se pueden permitir de nuevo desde los ajustes del sitio en el navegador"
          >
            <BellOff :size="14" :stroke-width="1.8" />
            Notificaciones bloqueadas por el navegador
          </span>
        </div>
        <!-- Acciones de la seccion en la cabecera, a la derecha: las secciones las ponen aqui con Teleport -->
        <div id="staff-hero-actions" class="staff-hero-actions" />
      </header>

      <p v-if="stockAlert && activeTab !== 'inventario'" class="stock-alert" role="alert">
        <span>
          Queda poco <strong>{{ stockAlert.name }}</strong>: {{ formatQty(stockAlert.stock, stockAlert.unit) }}
          (mínimo {{ formatQty(stockAlert.minStock, stockAlert.unit) }}).
        </span>
        <span class="stock-alert-actions">
          <button class="button secondary" type="button" @click="selectTab('inventario')">Ver inventario</button>
          <button class="button secondary" type="button" @click="stockAlert = null">Cerrar</button>
        </span>
      </p>

      <!-- Imprimir ticket desde un dispositivo sin RawBT (cola o historial) -->
      <p v-if="printNotice && (activeTab === 'cola' || activeTab === 'historial')" class="action-error" role="alert">
        {{ printNotice }}
        <button class="button secondary" type="button" @click="printNotice = ''">Cerrar</button>
      </p>

      <p v-if="activeTab === 'historial' && deleteError" class="action-error" role="alert">
        {{ deleteError }}
        <button class="button secondary" type="button" @click="deleteError = ''">Cerrar</button>
      </p>

      <!-- Cola -->
      <p v-if="activeTab === 'cola' && actionError" class="action-error" role="alert">
        {{ actionError }}
        <button class="button secondary" type="button" @click="actionError = ''">Cerrar</button>
      </p>
      <section v-if="activeTab === 'cola'" class="queue-board">
        <div v-for="group in groupedQueue" :id="`cola-${group.status}`" :key="group.status" class="queue-column">
          <h2>{{ queueHeading(group.status, group.orders.length) }}</h2>
          <div v-if="!group.orders.length" class="order-card order-card--empty" :class="`status-${group.status}`">
            <Inbox :size="22" :stroke-width="1.6" />
            <span>Nada aquí ahora mismo.</span>
          </div>
          <!-- Al entrar una tarjeta en la columna (pedido nuevo o que llega de otra) aparece
               deslizandose, y las de debajo bajan suavemente para hacerle sitio. -->
          <TransitionGroup tag="div" name="card" class="queue-cards">
          <div
            v-for="order in group.orders"
            :key="order.id"
            class="order-card"
            :class="[`status-${order.status}`, { 'order-card--new': order._isNew, 'order-card--closed': group.status === 'COBRADO' }]"
          >
            <div class="order-info">
              <div class="order-head">
                <!-- Volver al estado anterior: chevron en la esquina, lejos de los botones de avanzar -->
                <button
                  v-if="prevStatusLabel(order)"
                  class="back-chevron"
                  type="button"
                  :aria-label="`${prevStatusLabel(order)}: ${order.code}`"
                  :title="prevStatusLabel(order)"
                  :disabled="busyOrderId === order.id"
                  @click="goBack(order)"
                >
                  <ChevronLeft :size="18" :stroke-width="2" aria-hidden="true" />
                </button>
                <!-- Modificar (antes de cobrarlo): a la izquierda, lejos de la x de cancelar; abre el pedido en "Tomar pedido" -->
                <button
                  v-if="group.status !== 'COBRADO' && canEditOrder(order)"
                  class="card-edit"
                  type="button"
                  :aria-label="`Modificar el pedido ${order.code}`"
                  title="Modificar pedido"
                  :disabled="busyOrderId === order.id"
                  @click="editOrder(order)"
                >
                  <Pencil :size="15" :stroke-width="1.9" aria-hidden="true" />
                </button>
                <span class="order-code">{{ order.code }}</span>
                <!-- A la derecha: mesa u hora de recogida, y quien lo movio por ultima vez (el NUEVO
                     de un pedido web no tiene a nadie) -->
                <span class="order-head-right">
                  <span class="service">{{ serviceLabel(order) }}</span>
                  <span
                    v-if="handledBy(order)"
                    class="handled-by"
                    :title="`Gestionado por ${handledBy(order)!.staffName}`"
                  >
                    <UserAvatar :avatar="handledBy(order)!.staffAvatar" :name="handledBy(order)!.staffName" :size="22" />
                    <span class="sr-only">Gestionado por {{ handledBy(order)!.staffName }}</span>
                  </span>
                  <!-- Últimos cobrados: solo reimprimir, con un icono en la cabecera para que la tarjeta sea pequeña -->
                  <button
                    v-if="group.status === 'COBRADO' && ticketPrintingEnabled"
                    class="reprint"
                    type="button"
                    :aria-label="`Imprimir ticket del pedido ${order.code}`"
                    title="Imprimir ticket"
                    @click="printOrderTicket(order)"
                  >
                    <Printer :size="16" :stroke-width="1.8" aria-hidden="true" />
                  </button>
                  <!-- Cancelar: una x en la esquina; pide confirmacion abajo, en la tarjeta -->
                  <button
                    v-if="group.status !== 'COBRADO' && !order.payments?.length"
                    class="card-cancel"
                    type="button"
                    :aria-label="`Cancelar el pedido ${order.code}`"
                    title="Cancelar pedido"
                    :disabled="busyOrderId === order.id || pendingCancelId === order.id"
                    @click="pendingCancelId = order.id"
                  >
                    <X :size="16" :stroke-width="2" aria-hidden="true" />
                  </button>
                </span>
              </div>
              <!-- En "Últimos cobrados" (ya cerrados) no hace falta el cliente -->
              <template v-if="group.status !== 'COBRADO'">
                <span v-if="order.customer" class="order-customer order-customer--stacked">
                  <UserAvatar :avatar="order.customer.avatar" :name="order.customer.name" :size="36" />
                  <strong>{{ order.customer.name }}</strong>
                </span>
                <!-- Sin cliente: el boton de asignar ocupa el sitio del avatar, encima del texto -->
                <span v-else class="order-customer order-customer--stacked">
                  <button
                    v-if="assigningId !== order.id"
                    class="assign-icon"
                    type="button"
                    :aria-label="`Asignar cliente al pedido ${order.code}`"
                    title="Asignar cliente"
                    :disabled="busyOrderId === order.id"
                    @click="assigningId = order.id"
                  >
                    <UserPlus :size="18" :stroke-width="1.8" aria-hidden="true" />
                  </button>
                  <strong class="muted">Cliente anónimo</strong>
                </span>
              </template>
              <OrderItems :items="order.items" list prices />
              <!-- Para llevar ya lo dice la cabecera; aqui, sobre todo, mesa o barra que se lo llevan -->
              <p v-if="order.packagingCents || (order.takeaway && order.serviceType === 'MESA')" class="muted packaging-note">
                + Empaque para llevar{{ order.packagingCents ? ` (${formatPrice(order.packagingCents)})` : "" }}
              </p>
              <p v-if="order.redemption" class="muted discount-note">
                <!-- Hasta cobrarlo, el canje se cambia o se quita tocandolo (como en el ticket de tomar pedido) -->
                <button
                  v-if="group.status !== 'COBRADO' && !order.paidAt && !order.payments?.length"
                  type="button"
                  class="link-button"
                  title="Cambiar o quitar el canje"
                  :disabled="busyOrderId === order.id"
                  @click="openRedeem(order)"
                >Canje de sellos · {{ order.redemption.name }}</button><template v-else>Canje de sellos · {{ order.redemption.name }}</template>: − {{ formatPrice(order.redemption.amountCents) }}
              </p>
              <p v-if="order.discount" class="muted discount-note">
                Descuento · {{ discountLabel(order.discount) }}: − {{ formatPrice(order.discount.amountCents) }}
              </p>
              <!-- Como en el ticket de tomar pedido: que no se olvide el producto gratis antes de cobrar. -->
              <div v-if="order.customer?.rewardAvailable && !order.paidAt && !order.redemption && !order.payments?.length" class="reward-alert" role="status">
                <Stamp :size="18" :stroke-width="1.8" aria-hidden="true" />
                <span>Tiene un <strong>canje de sellos</strong> disponible.</span>
                <button class="link-button" type="button" :disabled="busyOrderId === order.id" @click="openRedeem(order)">
                  Aplicar canje
                </button>
              </div>
              <p v-if="order.note" class="muted">Nota: {{ order.note }}</p>
              <!-- Para que barra vea que cambio lo que estaba preparando -->
              <p v-if="order.editedAt && group.status !== 'COBRADO'" class="edited-note">
                <Pencil :size="13" :stroke-width="2" aria-hidden="true" />
                <span>Modificado {{ formatTime(order.editedAt) }}{{ order.editedByName ? ` · ${order.editedByName}` : "" }}</span>
              </p>
              <!-- En "Últimos cobrados" sobra: todos lo estan -->
              <p v-if="order.paidAt && group.status !== 'COBRADO'" class="paid-note">
                <Check :size="14" :stroke-width="2.2" aria-hidden="true" />
                <span>Cobrado · {{ paymentDetail(order) }}{{ order.paidByName ? ` · ${order.paidByName}` : "" }}</span>
              </p>
              <!-- Cuenta dividida a medias: lo que ya pagaron y lo que falta -->
              <p v-else-if="order.payments?.length && group.status !== 'COBRADO'" class="paid-note partial-note">
                <Split :size="14" :stroke-width="2.2" aria-hidden="true" />
                <span>
                  Pagado {{ formatPrice(order.paidCents) }} de {{ formatPrice(order.totalCents) }} ({{ order.payments.length }}
                  {{ order.payments.length === 1 ? "parte" : "partes" }}) · <strong>falta {{ formatPrice(order.remainingCents) }}</strong>
                </span>
              </p>
            </div>
            <!-- El importe, destacado abajo a la derecha (en todas las columnas de la cola). En el
                 movil, a la izquierda en la misma fila, la camara para subir una foto o un video de
                 un producto del pedido (se revisa en «Fotos de productos»). -->
            <div class="card-foot">
              <button
                class="card-media"
                type="button"
                :aria-label="`Foto o vídeo de un producto del pedido ${order.code}`"
                title="Foto o vídeo de un producto"
                @click="openMedia(order)"
              >
                <Camera :size="17" :stroke-width="1.8" aria-hidden="true" />
              </button>
              <span class="ticket-total tabular-nums">{{ formatPrice(order.totalCents) }}</span>
            </div>

            <div v-if="assigningId === order.id" class="assign-box">
              <p class="assign-title">
                <UserPlus :size="15" :stroke-width="1.8" aria-hidden="true" />
                Asignar cliente
              </p>
              <CustomerLookup @found="doAssign(order, $event)" />
              <button class="button secondary" type="button" @click="assigningId = ''">No asignar</button>
            </div>

            <!-- Confirmacion de cancelacion: "No" queda donde estaba la accion principal, para que un
                 doble toque no cancele; el "Si" va despues y en rojo. -->
            <div v-if="pendingCancelId === order.id" class="cancel-confirm" role="alert">
              <p>
                <strong>¿Cancelar el pedido <span class="nowrap">{{ order.code }}</span>?</strong>
                {{ order.status === "ENTREGADO" && order.awaitingPayment ? "Ya está servido y sin cobrar: quedará como no pagado." : "" }}
                No se puede deshacer.
              </p>
              <div class="order-actions">
                <button class="button secondary" type="button" :disabled="busyOrderId === order.id" @click="pendingCancelId = ''">
                  No, mantener
                </button>
                <button class="button danger-solid" type="button" :disabled="busyOrderId === order.id" @click="doCancel(order)">
                  <X :size="16" :stroke-width="1.8" aria-hidden="true" />
                  {{ busyOrderId === order.id ? "Cancelando…" : "Sí, cancelar" }}
                </button>
              </div>
            </div>
            <!-- Cobro (mesa y barra): un toque en el metodo de pago -->
            <div v-else-if="payingId === order.id" class="pay-box">
              <span class="muted">{{ order.awaitingPayment ? "Cobrar" : "Servir y cobrar" }} {{ formatPrice(order.totalCents) }} con:</span>
              <div class="pay-methods">
                <button
                  v-for="method in PAYMENT_OPTIONS"
                  :key="method"
                  class="button"
                  type="button"
                  :disabled="busyOrderId === order.id"
                  @click="askWhoPays(() => (method === 'EFECTIVO' ? openCash(order) : doPay(order, method)))"
                >
                  {{ PAYMENT_LABELS[method] }}
                </button>
              </div>
              <div class="pay-extra">
                <!-- Mesa y barra: cada persona paga su parte (por productos, a partes iguales o cantidad libre) -->
                <button v-if="order.awaitingPayment" class="button secondary" type="button" :disabled="busyOrderId === order.id" @click="openSplit(order)">
                  <Split :size="16" :stroke-width="1.8" aria-hidden="true" />
                  Dividir cuenta
                </button>
                <button class="button secondary" type="button" :disabled="busyOrderId === order.id" @click="openDiscount(order)">
                  <Percent :size="16" :stroke-width="1.8" aria-hidden="true" />
                  {{ order.discount ? "Cambiar descuento" : "Descuento" }}
                </button>
                <button class="button secondary" type="button" @click="payingId = ''">Volver</button>
              </div>
            </div>
            <div v-else-if="group.status !== 'COBRADO'" class="order-actions order-actions--row">
              <button
                v-if="order.awaitingPayment"
                :class="group.status === 'POR_COBRAR' ? 'button' : 'button secondary'"
                type="button"
                :disabled="busyOrderId === order.id"
                @click="order.payments?.length ? openSplit(order) : (payingId = order.id)"
              >
                <Banknote :size="16" :stroke-width="1.8" aria-hidden="true" />
                {{ order.payments?.length ? "Cobrar resto" : "Cobrar" }}
              </button>
              <button
                v-if="nextStatus(order.status)"
                class="button"
                type="button"
                :disabled="busyOrderId === order.id"
                @click="paysOnDelivery(order) ? (payingId = order.id) : advance(order)"
              >
                <Check :size="16" :stroke-width="2" aria-hidden="true" />
                Servido
              </button>
              <button v-if="ticketPrintingEnabled" class="button secondary" type="button" @click="printOrderTicket(order)">
                <Printer :size="16" :stroke-width="1.8" aria-hidden="true" />
                Ticket
              </button>
            </div>
          </div>
          </TransitionGroup>
        </div>
      </section>

      <!-- Tomar pedido (mesero / barra) -->
      <section v-else-if="activeTab === 'tomar'">
        <StaffOrderTaker @split="openSplitNow" />
      </section>

      <!-- Historial -->
      <!-- Pantallas anchas apaisadas: pedidos a la izquierda; filtros a la derecha, fijos al hacer scroll -->
      <section v-else-if="activeTab === 'historial'" class="wide-layout">
        <aside class="wide-aside wide-aside--sticky">
          <HistoryFilters @change="onHistoryFilter" />
        </aside>
        <div class="wide-main history-list">
        <p v-if="historyLoading" class="muted">Cargando historial…</p>
        <EmptyState v-else-if="!historyOrders.length && historyFiltered" :icon="SearchX" title="Ningún pedido coincide con los filtros" />
        <EmptyState v-else-if="!historyOrders.length" :icon="History" title="Todavía no hay pedidos entregados ni cancelados" />
        <div v-for="order in historyOrders" :key="order.id" class="card history-row">
          <div class="order-info">
            <!-- El cliente en la misma linea que el codigo -->
            <span class="history-head">
              <span class="order-code">{{ order.code }}</span>
              <span v-if="order.customer" class="order-customer">
                <UserAvatar :avatar="order.customer.avatar" :name="order.customer.name" :size="24" />
                <strong>{{ order.customer.name }}</strong>
              </span>
              <strong v-else class="muted">Cliente anónimo</strong>
            </span>
            <OrderItems :items="order.items" list />
            <!-- 1. Mesa y fecha; 2. quien lo tomo y quien lo cobro; 3. lo cobrado y el cambio (juntas) -->
            <div class="history-meta">
              <p class="muted">
                {{ order.serviceType ? `${serviceLabel(order)} · ` : "" }}{{ formatDateTime(order.updatedAt) }}
              </p>
              <!-- Los pedidos web no tienen quien los tome -->
              <p v-if="takenBy(order) || order.paidByName" class="history-people">
                <span v-if="takenBy(order)" class="history-person">
                  <span class="muted">Tomado por</span>
                  <UserAvatar :avatar="takenBy(order)!.staffAvatar" :name="takenBy(order)!.staffName" :size="22" />
                  <strong>{{ takenBy(order)!.staffName }}</strong>
                </span>
                <span v-if="order.paidByName" class="history-person">
                  <span class="muted">Cobrado por</span>
                  <UserAvatar :avatar="order.paidByAvatar" :name="order.paidByName" :size="22" />
                  <strong>{{ order.paidByName }}</strong>
                </span>
              </p>
              <p v-if="order.paidAt" class="muted">
                Cobrado {{ formatPrice(order.totalCents) }} con {{ paymentDetail(order) }}
              </p>
            </div>
            <p v-if="order.redemption" class="muted discount-note">
              Canje de sellos · {{ order.redemption.name }}: − {{ formatPrice(order.redemption.amountCents) }}{{
                order.redemption.staffName ? ` · ${order.redemption.staffName}` : ""
              }}
            </p>
            <p v-if="order.discount" class="muted discount-note">
              Descuento · {{ discountLabel(order.discount) }}: − {{ formatPrice(order.discount.amountCents) }}{{
                order.discount.staffName ? ` · ${order.discount.staffName}` : ""
              }}
            </p>
            <button
              v-if="ticketPrintingEnabled && order.status !== 'CANCELADO'"
              class="button secondary history-print"
              type="button"
              @click="printOrderTicket(order)"
            >
              <Printer :size="16" :stroke-width="1.8" aria-hidden="true" />
              Imprimir ticket
            </button>
            <!-- Solo gestion. Confirmacion en la propia tarjeta (sin confirm() del navegador). -->
            <template v-if="staff?.role === 'gestion'">
              <div v-if="confirmDeleteId === order.id" class="history-delete-confirm" role="group" :aria-label="`Eliminar pedido ${order.code}`">
                <span>¿Eliminar el pedido {{ order.code }}? Se devuelve el stock y se quitan sus sellos. No se puede deshacer.</span>
                <span class="history-delete-actions">
                  <button class="button secondary delete" type="button" :disabled="busyOrderId === order.id" @click="confirmDelete(order)">
                    {{ busyOrderId === order.id ? "Eliminando…" : "Eliminar" }}
                  </button>
                  <button class="button secondary" type="button" :disabled="busyOrderId === order.id" @click="confirmDeleteId = ''">Cancelar</button>
                </span>
              </div>
              <button v-else class="button secondary delete history-delete" type="button" @click="confirmDeleteId = order.id">
                <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
                Eliminar pedido
              </button>
            </template>
          </div>
          <!-- Estado arriba; el importe del ticket, destacado abajo a la derecha (tachado si se cancelo) -->
          <span class="history-status">
            <span class="status-badge" :class="`status-${order.status}`">{{ statusLabel(order.status) }}</span>
            <span class="ticket-total tabular-nums" :class="{ 'ticket-total--void': order.status === 'CANCELADO' }">
              {{ formatPrice(order.totalCents) }}
            </span>
          </span>
        </div>
        </div>
      </section>

      <!-- Inventario (barra registra; gestion ademas administra) -->
      <section v-else-if="activeTab === 'inventario'">
        <InventoryAdmin />
      </section>

      <!-- Recetario: como se elabora cada producto (barra y gestion, solo lectura) -->
      <section v-else-if="activeTab === 'recetario'">
        <RecipeBook />
      </section>

      <!-- Carta (solo gestion) -->
      <section v-else-if="activeTab === 'carta'">
        <MenuAdmin />
      </section>

      <!-- Cafe en grano en bolsas (solo gestion) -->
      <section v-else-if="activeTab === 'cafe'">
        <CoffeeAdmin />
      </section>

      <!-- Clientes (barra y gestion) -->
      <section v-else-if="activeTab === 'clientes'">
        <CustomersAdmin />
      </section>

      <!-- Portada de la carta (solo gestion) -->
      <section v-else-if="activeTab === 'portada'">
        <HeroAdmin />
      </section>

      <!-- Novedades por email (solo gestion) -->
      <section v-else-if="activeTab === 'novedades'">
        <NewsletterAdmin />
      </section>

      <section v-else-if="activeTab === 'redes'">
        <SocialMediaPanel />
      </section>

      <!-- Personal (solo gestion) -->
      <section v-else-if="activeTab === 'personal'">
        <StaffAdmin />
      </section>

      <!-- Opiniones de los clientes (solo gestion) -->
      <section v-else-if="activeTab === 'opiniones'">
        <ReviewsAdmin />
      </section>

      <!-- Subidas, tarifas e historial de precios (solo gestion) -->
      <section v-else-if="activeTab === 'precios'">
        <PricingAdmin />
      </section>

      <!-- Precios de la competencia (solo gestion) -->
      <section v-else-if="activeTab === 'competencia'">
        <CompetitorsAdmin />
      </section>

      <!-- Proveedores: precios y archivos (solo gestion) -->
      <section v-else-if="activeTab === 'proveedores'">
        <SuppliersAdmin />
      </section>

      <!-- Fotos de clientes: moderacion (solo gestion) -->
      <section v-else-if="activeTab === 'fotos'">
        <PhotosModeration />
      </section>

      <!-- Fotos reales de los productos que sube cada persona (menu de su sesion) -->
      <section v-else-if="activeTab === 'mis-fotos'">
        <StaffProductPhotos />
      </section>

      <!-- Cierre de caja (solo gestion) -->
      <section v-else-if="activeTab === 'caja'">
        <CashClosingAdmin />
      </section>

      <!-- Resumen del local (solo gestion, con su propia cuenta) -->
      <section v-else-if="activeTab === 'resumen'">
        <DashboardAdmin />
      </section>

      <!-- Gastos operativos: gastos fijos y sueldos (solo gestion) -->
      <section v-else-if="activeTab === 'operativos'">
        <OperatingCostsAdmin />
      </section>

      <!-- Configuracion: pedidos de clientes y pie de pagina (solo gestion) -->
      <section v-else-if="activeTab === 'horarios'">
        <ShiftsAdmin />
      </section>

      <!-- Tareas asignadas al personal -->
      <section v-else-if="activeTab === 'tareas'">
        <TasksAdmin />
      </section>

      <section v-else-if="activeTab === 'pie'">
        <SiteSettingsAdmin />
      </section>
    </template>
    <StaffActingPicker
      v-if="pendingMediaOrder"
      title="¿Quién hace la foto?"
      back-label="Volver"
      @chosen="onMediaAuthorChosen"
      @cancel="pendingMediaOrder = null"
    />
    <QueueMediaDialog v-if="mediaOrder" :order="mediaOrder" @close="mediaOrder = null" />
    <StaffActingPicker
      v-if="pendingPayAction"
      title="¿Quién cobra?"
      back-label="Volver"
      @chosen="onPayerChosen"
      @cancel="pendingPayAction = null"
    />
    <CashChangeDialog
      ref="cashDialog"
      :total-cents="splitCashPart ? splitCashPart.amountCents : cashOrder?.totalCents ?? 0"
      :busy="splitCashPart ? !!splitOrder && busyOrderId === splitOrder.id : !!cashOrder && busyOrderId === cashOrder.id"
      @confirm="payCash"
    />
    <SplitBillDialog
      ref="splitDialog"
      :order="splitOrder"
      :busy="!!splitOrder && busyOrderId === splitOrder.id"
      :error="splitError"
      :can-reprint="ticketPrintingEnabled"
      @pay="onSplitPay"
      @undo="undoSplitPart"
      @reprint="reprintSplitPart"
      @closed="splitOrderId = ''"
    />
    <DiscountDialog
      ref="discountDialog"
      :gross-cents="grossOf(discountOrder)"
      :redeem-cents="discountOrder?.redemption?.amountCents ?? 0"
      :busy="!!discountOrder && busyOrderId === discountOrder.id"
      :error="discountError"
      @apply="applyDiscount"
    />
    <RedeemDialog
      ref="redeemDialog"
      :gross-cents="grossOf(discountOrder)"
      :lines="discountOrder?.items ?? []"
      :customer="discountOrder?.customer ?? null"
      :discount="discountInputOf(discountOrder?.discount)"
      :busy="!!discountOrder && busyOrderId === discountOrder.id"
      :error="discountError"
      @apply="applyRedemption"
    />
  </main>
</template>

<script setup lang="ts">
import EmptyState from "~/components/EmptyState.vue";
import { gql } from "graphql-tag";
import { Banknote, Bell, BellOff, BellRing, Camera, Check, ChevronLeft, History, Inbox, Percent, Pencil, Printer, SearchX, Split, Stamp, Trash2, UserPlus, X } from "lucide-vue-next";
import { useStaffAuth } from "~/composables/useAuth";
import {
  PAYMENT_LABELS,
  PAYMENT_OPTIONS,
  canEditOrder,
  discountInputOf,
  discountLabel,
  paymentDetail,
  useEditingOrder,
  useStaffOrders,
  type CustomerMatch,
  type DiscountInput,
  type RedemptionInput,
  type HistoryFilter,
  type PaymentMethod,
} from "~/composables/useStaffOrders";
import { primeAudio } from "~/composables/useOrderChime";
import { useTicketPrinter } from "~/composables/useTicketPrinter";
import MenuAdmin from "~/components/MenuAdmin.vue";
import UserAvatar from "~/components/UserAvatar.vue";
import StaffLogin from "~/components/StaffLogin.vue";
import CashClosingAdmin from "~/components/CashClosingAdmin.vue";
import ReviewsAdmin from "~/components/ReviewsAdmin.vue";
import PhotosModeration from "~/components/PhotosModeration.vue";
import StaffProductPhotos from "~/components/StaffProductPhotos.vue";
import CoffeeAdmin from "~/components/CoffeeAdmin.vue";
import StaffAdmin from "~/components/StaffAdmin.vue";
import CompetitorsAdmin from "~/components/CompetitorsAdmin.vue";
import DashboardAdmin from "~/components/DashboardAdmin.vue";
import OperatingCostsAdmin from "~/components/OperatingCostsAdmin.vue";
import SuppliersAdmin from "~/components/SuppliersAdmin.vue";
import PricingAdmin from "~/components/PricingAdmin.vue";
import RecipeBook from "~/components/RecipeBook.vue";
import NewsletterAdmin from "~/components/NewsletterAdmin.vue";
import SocialMediaPanel from "~/components/SocialMediaPanel.vue";
import SiteSettingsAdmin from "~/components/SiteSettingsAdmin.vue";
import CustomersAdmin from "~/components/CustomersAdmin.vue";
import StaffOrderTaker from "~/components/StaffOrderTaker.vue";
import CashChangeDialog from "~/components/CashChangeDialog.vue";
import SplitBillDialog, { type SplitPart } from "~/components/SplitBillDialog.vue";
import StaffActingPicker from "~/components/StaffActingPicker.vue";
import QueueMediaDialog from "~/components/QueueMediaDialog.vue";
import DiscountDialog from "~/components/DiscountDialog.vue";
import RedeemDialog from "~/components/RedeemDialog.vue";
import HeroAdmin from "~/components/HeroAdmin.vue";
import CustomerLookup from "~/components/CustomerLookup.vue";
import OrderItems from "~/components/OrderItems.vue";
import HistoryFilters from "~/components/HistoryFilters.vue";
import InventoryAdmin from "~/components/InventoryAdmin.vue";
import ShiftsAdmin from "~/components/ShiftsAdmin.vue";
import TasksAdmin from "~/components/TasksAdmin.vue";
import { COST_ALERTS_COUNT_QUERY, formatQty, useInventoryAlerts } from "~/composables/useInventory";
import { goToSection, STAFF_SECTIONS, usePendingPhotosCount, useStaffBadges, useStaffSection } from "~/composables/useStaffSections";

const { staff } = useStaffAuth();
// Si la sesion ya estaba abierta (se restaura sola con la cookie, sin pasar por doLogin()),
// el audio nunca se desbloquea y el aviso sonoro queda mudo en silencio. Con esto, el primer
// toque/clic en cualquier parte del panel sirve tambien para desbloquearlo.
if (import.meta.client) {
  const primeOnce = () => {
    primeAudio();
    window.removeEventListener("pointerdown", primeOnce);
    window.removeEventListener("keydown", primeOnce);
  };
  onMounted(() => {
    window.addEventListener("pointerdown", primeOnce);
    window.addEventListener("keydown", primeOnce);
  });
  onBeforeUnmount(() => {
    window.removeEventListener("pointerdown", primeOnce);
    window.removeEventListener("keydown", primeOnce);
  });
}

const isLoggedIn = computed(() => !!staff.value);
const {
  groupedQueue,
  historyOrders,
  historyLoading,
  loadHistory,
  advance,
  goBack,
  paysOnDelivery,
  deliverAndPay,
  prevStatusLabel,
  cancelOrder,
  deleteOrder,
  deleteError,
  assignCustomer,
  markPaid,
  addPayment,
  undoPayment,
  setDiscounts,
  busyOrderId,
  actionError,
  nextStatus,
  statusLabel,
  serviceLabel,
  formatTime,
  formatDateTime,
  notificationPermission,
  requestNotificationPermission,
  notificationsMuted,
  toggleNotificationsMuted,
} = useStaffOrders(isLoggedIn);

const { lowCount, lastAlert: stockAlert } = useInventoryAlerts(isLoggedIn);

// Encabezado de cada columna en lenguaje natural: "1 nuevo", "3 servidos (sin cobrar)".
// EN_PREPARACION y LISTO no tienen columna (desactivados, ver useStaffOrders.ts).
const QUEUE_HEADINGS: Record<string, [singular: string, plural: string]> = {
  NUEVO: ["nuevo", "nuevos"],
  EN_PREPARACION: ["en preparación", "en preparación"],
  LISTO: ["listo", "listos"],
  POR_COBRAR: ["servido sin cobrar", "servidos sin cobrar"],
};
function queueHeading(status: string, count: number) {
  if (status === "COBRADO") return "Últimos cobrados";
  const words = QUEUE_HEADINGS[status];
  if (!words) return `${statusLabel(status)} (${count})`;
  return `${count} ${count === 1 ? words[0] : words[1]}`;
}

const historyFiltered = ref(false);
function onHistoryFilter(filter: HistoryFilter) {
  historyFiltered.value = Object.values(filter).some(Boolean);
  loadHistory(filter);
}

/** Ultimo miembro del personal que cambio el estado del pedido (o lo tomo), si lo hay. */
function handledBy(order: any): { staffName: string; staffAvatar?: string | null } | null {
  const history: any[] = order.statusHistory ?? [];
  for (let i = history.length - 1; i >= 0; i--) if (history[i].staffName) return history[i];
  return null;
}

/** Quien tomo el pedido: el primer cambio es la creacion (en uno web no hay nadie; "guardar y
 *  pagar" lo crea ya entregado). */
function takenBy(order: any): { staffName: string; staffAvatar?: string | null } | null {
  const created = order.statusHistory?.[0];
  return created?.staffName ? created : null;
}
// En la propia pestaña de inventario el aviso sobra (ya se ve en rojo): no se guarda para despues.
watch(stockAlert, (alert) => {
  if (alert && activeTab.value === "inventario") stockAlert.value = null;
});

const pendingCancelId = ref("");
const payingId = ref("");
// Cuenta compartida: antes de cobrar, quien cobra (queda como la persona elegida, como al tomar
// un pedido). Si vuelven sin elegir, no se cobra.
const pendingPayAction = ref<(() => void) | null>(null);
function askWhoPays(action: () => void) {
  if (staff.value?.shared) pendingPayAction.value = action;
  else action();
}
function onPayerChosen() {
  const action = pendingPayAction.value;
  pendingPayAction.value = null;
  action?.();
}
// Camara de la tarjeta (movil): foto o video de un producto del pedido. En la cuenta compartida,
// antes, quien la hace: la foto queda a su nombre (y cuenta para su plus de fotos).
const mediaOrder = ref<any>(null);
const pendingMediaOrder = ref<any>(null);
function openMedia(order: any) {
  if (staff.value?.shared) pendingMediaOrder.value = order;
  else mediaOrder.value = order;
}
function onMediaAuthorChosen() {
  mediaOrder.value = pendingMediaOrder.value;
  pendingMediaOrder.value = null;
}
async function doPay(order: any, method: PaymentMethod, cashReceivedCents: number | null = null) {
  // Mesa: se cobra aparte. Para llevar o web: se entrega y se cobra a la vez (cuenta en el cierre de caja).
  const done = order.awaitingPayment
    ? await markPaid(order, method, cashReceivedCents)
    : await deliverAndPay(order, method, cashReceivedCents);
  if (done) payingId.value = "";
}
// Ticket en la impresora termica (RawBT), si esta activado en Configuración.
const { enabled: ticketPrintingEnabled, printTicket, printPartTicket } = useTicketPrinter();
const printNotice = ref("");
// Modificar un pedido sin cobrar: se abre en "Tomar pedido" con sus productos (ver StaffOrderTaker).
const editingOrder = useEditingOrder();
function editOrder(order: any) {
  editingOrder.value = order;
  selectTab("tomar");
}
// Eliminar del historial (gestion): primero se pide confirmar en la tarjeta.
const confirmDeleteId = ref("");
async function confirmDelete(order: any) {
  if (await deleteOrder(order)) confirmDeleteId.value = "";
}
async function printOrderTicket(order: any) {
  printNotice.value = (await printTicket(order)) ?? "";
}
// Efectivo: el modal calcula el cambio antes de registrar el cobro.
const cashDialog = ref<InstanceType<typeof CashChangeDialog> | null>(null);
const cashOrder = ref<any>(null);
function openCash(order: any) {
  splitCashPart.value = null;
  cashOrder.value = order;
  cashDialog.value?.open();
}
async function payCash(cashReceivedCents: number) {
  if (splitCashPart.value) {
    const part = splitCashPart.value;
    await paySplitPart(part, cashReceivedCents);
    splitCashPart.value = null;
  } else if (cashOrder.value) await doPay(cashOrder.value, "EFECTIVO", cashReceivedCents);
  cashDialog.value?.close();
}

// Cuenta dividida (mesa y barra): cada persona paga su parte. Quien cobra se elige una vez, al
// abrirlo, y vale para todas las partes. El pedido se sigue en vivo desde la cola.
const splitDialog = ref<InstanceType<typeof SplitBillDialog> | null>(null);
const splitOrderId = ref("");
// Recien guardado desde «Tomar pedido», el pedido puede no haber llegado aun a la cola: mientras
// tanto vale el que devolvio la API (y despues, el que devuelve cada parte cobrada).
const splitFallback = ref<any>(null);
const splitOrder = computed(() => {
  if (!splitOrderId.value) return null;
  const inQueue = groupedQueue.value.flatMap((g: any) => g.orders).find((o: any) => o.id === splitOrderId.value);
  return inQueue ?? (splitFallback.value?.id === splitOrderId.value ? splitFallback.value : null);
});
const splitError = ref<string | null>(null);
// Parte en efectivo esperando lo que entrega el cliente (modal del cambio).
const splitCashPart = ref<SplitPart | null>(null);
function openSplit(order: any) {
  askWhoPays(() => openSplitNow(order));
}
// Desde «Tomar pedido» ya se pregunto quien lo toma: esa misma persona cobra las partes.
async function openSplitNow(order: any) {
  splitFallback.value = order;
  splitOrderId.value = order.id;
  splitError.value = null;
  payingId.value = "";
  await nextTick();
  splitDialog.value?.open();
}
function onSplitPay(part: SplitPart) {
  splitError.value = null;
  if (part.method === "EFECTIVO") {
    splitCashPart.value = part;
    cashDialog.value?.open();
  } else paySplitPart(part, null);
}
async function paySplitPart(part: SplitPart, cashReceivedCents: number | null) {
  if (!splitOrder.value) return;
  const { order, error } = await addPayment(splitOrder.value, {
    method: part.method,
    units: part.units,
    parts: part.parts,
    amountCents: part.mode === "LIBRE" ? part.amountCents : null,
    cashReceivedCents,
  });
  if (error || !order) {
    splitError.value = error;
    return;
  }
  splitFallback.value = order;
  splitDialog.value?.partDone();
  // Ticket de esta persona (si la impresion esta activada).
  if (ticketPrintingEnabled.value) printNotice.value = (await printPartTicket(order, order.payments.length - 1)) ?? "";
  // Ya esta todo: el pedido queda cobrado (y, si estaba servido, sale de la cola).
  if (order.paidAt) splitDialog.value?.close();
}
// Si otra tablet cobra lo que faltaba (o lo cancela), el pedido sale de la cola: el modal se cierra.
watch(splitOrder, (order) => {
  if (splitOrderId.value && (!order || order.paidAt)) splitDialog.value?.close();
});
async function undoSplitPart() {
  if (!splitOrder.value) return;
  const { order, error } = await undoPayment(splitOrder.value);
  if (order) splitFallback.value = order;
  splitError.value = error;
}
async function reprintSplitPart(index: number) {
  if (splitOrder.value) printNotice.value = (await printPartTicket(splitOrder.value, index)) ?? "";
}
// Descuento al cobrar: se guarda en el pedido (con motivo) y el importe a cobrar baja al momento.
// Descuento y canje de sellos: cada uno en su modal, los dos sobre discountOrder. La API fija ambos a la
// vez, asi que al guardar uno se le manda tambien el otro tal como esta.
const discountDialog = ref<InstanceType<typeof DiscountDialog> | null>(null);
const redeemDialog = ref<InstanceType<typeof RedeemDialog> | null>(null);
const discountOrder = ref<any>(null);
const discountError = ref<string | null>(null);
// El pedido sin canje ni descuento.
function grossOf(order: any) {
  return order ? order.totalCents + (order.discount?.amountCents ?? 0) + (order.redemption?.amountCents ?? 0) : 0;
}
// open() mira los datos del pedido que recibe el modal: hay que esperar a que le lleguen los de este.
async function openDiscount(order: any) {
  discountOrder.value = order;
  discountError.value = null;
  await nextTick();
  discountDialog.value?.open(discountInputOf(order.discount));
}
async function openRedeem(order: any) {
  discountOrder.value = order;
  discountError.value = null;
  await nextTick();
  redeemDialog.value?.open(order.redemption);
}
async function applyDiscount(discount: DiscountInput | null) {
  const order = discountOrder.value;
  if (!order) return;
  const redemption = order.redemption ? { lineIndex: order.redemption.lineIndex } : null;
  discountError.value = await setDiscounts(order, { redemption, discount });
  if (!discountError.value) discountDialog.value?.close();
}
async function applyRedemption(redemption: RedemptionInput | null) {
  const order = discountOrder.value;
  if (!order) return;
  discountError.value = await setDiscounts(order, { redemption, discount: discountInputOf(order.discount) });
  if (!discountError.value) redeemDialog.value?.close();
}
function paymentLabel(method: PaymentMethod | null) {
  return method ? PAYMENT_LABELS[method] : "";
}
function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
const assigningId = ref("");
async function doAssign(order: any, customer: CustomerMatch) {
  if (await assignCustomer(order, customer)) assigningId.value = "";
}
async function doCancel(order: any) {
  await cancelOrder(order);
  pendingCancelId.value = "";
}

// Secciones y grupos del menu: composables/useStaffSections.ts. El menu (components/StaffNav.vue,
// en la barra superior) cambia la seccion en la URL; aqui solo se lee.
const activeTab = useStaffSection();
// Secciones con diseño ancho de dos columnas en pantallas apaisadas (.wide-layout en assets/main.css):
// su titulo se alinea con las columnas.
const WIDE_SECTIONS: string[] = ["caja", "tomar", "opiniones", "personal", "portada", "cafe", "novedades", "clientes", "carta", "pie", "historial", "horarios", "tareas", "competencia", "proveedores", "resumen", "operativos", "precios", "fotos", "mis-fotos"];
const sectionLabel = computed(() => STAFF_SECTIONS.find((s) => s.id === activeTab.value)?.label ?? "");
const selectTab = goToSection;

watch(
  [activeTab, isLoggedIn],
  ([id, loggedIn]) => {
    if (id === "inventario") stockAlert.value = null;
    if (id === "historial" && loggedIn) loadHistory();
  },
  { immediate: true }
);

// Fotos de clientes pendientes de moderar (solo gestion las modera): se vuelve a mirar cada minuto.
const pendingPhotos = usePendingPhotosCount();
const { result: pendingPhotosResult } = useQuery<{ pendingProductPhotosCount: number }>(
  gql`query PendingProductPhotosCount { pendingProductPhotosCount }`,
  null,
  () => ({ enabled: staff.value?.role === "gestion", pollInterval: 60_000 })
);
watch(pendingPhotosResult, (r) => {
  if (r) pendingPhotos.value = r.pendingProductPhotosCount;
});

// Tareas pendientes para hoy o atrasadas (las propias; en una cuenta compartida, las de todos).
const { result: dueTasksResult } = useQuery<{ dueTasksCount: number }>(
  gql`query DueTasksCount { dueTasksCount }`,
  null,
  () => ({ enabled: isLoggedIn.value, pollInterval: 60_000, fetchPolicy: "cache-and-network" })
);

// Insumos que han subido y gestion aun no ha revisado (Proveedores › Cambios).
const { result: costAlertsResult } = useQuery<{ costAlertsCount: number }>(COST_ALERTS_COUNT_QUERY, null, () => ({
  enabled: isLoggedIn.value && staff.value?.role === "gestion",
  pollInterval: 300_000,
  fetchPolicy: "cache-and-network",
}));

// Contadores del menu: pedidos en cola, insumos bajo minimo, tareas para hoy, subidas de coste y fotos por moderar.
const badges = useStaffBadges();
watchEffect(() => {
  badges.value = {
    // Solo lo pendiente: los ultimos cobrados ya estan cerrados.
    cola: groupedQueue.value
      .filter((g: { status: string }) => g.status !== "COBRADO")
      .reduce((sum: number, g: { orders: unknown[] }) => sum + g.orders.length, 0),
    inventario: lowCount.value,
    tareas: dueTasksResult.value?.dueTasksCount ?? 0,
    proveedores: staff.value?.role === "gestion" ? costAlertsResult.value?.costAlertsCount ?? 0 : 0,
    fotos: pendingPhotos.value,
  };
});
</script>

<style scoped>
.page-staff { padding-bottom: 60px; }
/* Al saltar a una columna desde la barra de acceso rapido, que no quede bajo la barra superior */
.queue-column { scroll-margin-top: 80px; }

.account-hero { margin-bottom: 22px; }
.staff-hero { display: flex; align-items: flex-end; justify-content: space-between; flex-wrap: wrap; gap: 0; }
.staff-hero-actions { display: flex; gap: 8px; margin-left: auto; }
.staff-hero-actions:empty { display: none; }
.staff-who { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
/* Estado de las notificaciones: pastilla con icono, turquesa si estan activas y roja si no. */
.notif-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid var(--accent);
  background: color-mix(in srgb, var(--accent) 18%, transparent);
  color: var(--accent-strong);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}
.notif-status--off {
  border-color: var(--danger);
  background: color-mix(in srgb, var(--danger) 12%, transparent);
  color: var(--danger);
}
.notif-button { display: inline-flex; align-items: center; gap: 8px; }
.order-customer { display: flex; align-items: center; gap: 8px; }
.login-hero { text-align: center; }
.order-head { display: flex; align-items: center; gap: 8px; }
/* Aire entre encabezado, cliente y productos de cada tarjeta de la cola */
.order-card .order-head { margin-bottom: 12px; }
.order-card .order-customer { margin-bottom: 4px; }
/* Cola: cliente centrado, con el avatar encima del nombre */
.order-customer--stacked { flex-direction: column; justify-content: center; gap: 4px; text-align: center; }
/* Productos del pedido en la cola: mas grandes que el texto secundario (14px), se leen de lejos */
.order-card .order-items { margin: 10px 0 12px; font-size: 16px; line-height: 1.4; }
.packaging-note { margin: -6px 0 10px; font-size: 14px; }
.order-head-right { margin-left: auto; display: flex; align-items: center; gap: 6px; min-width: 0; }
.handled-by { display: inline-flex; }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
  white-space: nowrap;
}
.notif-toggle { font-family: inherit; cursor: pointer; transition: background 0.15s ease, color 0.15s ease; }
.notif-toggle:hover { background: color-mix(in srgb, var(--accent) 30%, transparent); }
.notif-status--muted {
  border-color: var(--field-border);
  background: transparent;
  color: var(--text-muted);
}
.notif-status--muted:hover { background: color-mix(in srgb, var(--text) 8%, transparent); }

.service { font-size: 13px; font-weight: 600; color: var(--accent-strong); text-align: right; }
/* Elegir cliente: recuadro teñido de turquesa (como la confirmacion de cancelar, en rojo) */
.assign-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: 10px 0;
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--accent) 45%, transparent);
  background: color-mix(in srgb, var(--accent) 7%, transparent);
}
.assign-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--accent-strong);
}

.action-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 16px;
  padding: 10px 14px;
  border: 1px solid var(--danger);
  border-radius: 8px;
  color: var(--danger);
}

.order-code {
  display: block;
  font-family: ui-monospace, monospace;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: var(--accent);
}

.stock-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 12px;
  margin-bottom: 16px;
  padding: 10px 14px;
  border: 1px solid var(--danger);
  border-radius: 8px;
}
.stock-alert-actions { display: flex; gap: 8px; }

.queue-board { display: flex; flex-direction: column; gap: 28px; }
/* En escritorio el tablero usa mas ancho que la pagina (720 px) */
@media (min-width: 900px) {
  .queue-board, .staff-hero--queue {
    width: var(--staff-wide, min(1160px, calc(100vw - 40px)));
    position: relative;
    left: 50%;
    transform: translateX(-50%);
  }
}
@media (min-width: 640px) {
  .queue-board { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; align-items: start; }
}
@media (min-width: 900px) {
  /* En columnas: linea suave entre ellas, a toda la altura del tablero (stretch). */
  .queue-board { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0; align-items: stretch; }
  .queue-column { padding: 0 12px; }
  .queue-column:first-child { padding-left: 0; }
  .queue-column:last-child { padding-right: 0; }
  .queue-column + .queue-column { border-left: 1px solid color-mix(in srgb, var(--text) 15%, transparent); }
}

.order-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-left: 4px solid var(--border-strong);
  border-radius: 8px;
  padding: 14px 16px;
  margin-top: 10px;
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.order-card.status-NUEVO { border-left-color: var(--color4); }
.order-card.status-EN_PREPARACION { border-left-color: var(--color5); }
.order-card.status-LISTO { border-left-color: var(--accent-strong); }
.order-card.status-ENTREGADO { border-left-color: var(--danger); }
/* Ultimos cobrados: ya cerrados, en segundo plano respecto a lo pendiente */
.order-card--closed { border-left-color: var(--border-strong) !important; opacity: 0.8; }
/* Datos del cobro: una nota discreta */
.paid-note {
  display: flex;
  align-items: flex-start;
  gap: 5px;
  margin: 4px 0 0;
  color: var(--text-muted);
  font-size: 13px;
  line-height: 1.35;
}
.paid-note svg { flex: none; margin-top: 2px; color: var(--accent); }
.partial-note strong { color: var(--accent); }
.pay-box { display: flex; flex-direction: column; gap: 8px; }
.pay-methods { display: grid; grid-template-columns: minmax(0, 1fr); gap: 8px; }
.pay-methods .button { min-height: 44px; }
.pay-extra { display: flex; gap: 8px; flex-wrap: wrap; }
.discount-note { color: var(--accent); font-size: 14px; }
.history-print { align-self: flex-start; margin-top: 4px; }
.history-delete { align-self: flex-start; display: inline-flex; align-items: center; gap: 8px; }
.history-delete-confirm { display: flex; flex-direction: column; gap: 8px; margin-top: 4px; padding: 10px 12px; border: 1px solid var(--danger); border-radius: 8px; font-size: 14px; }
.history-delete-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.reward-alert {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin: 0 0 10px;
  padding: 8px 12px;
  border: 1px solid var(--accent);
  border-radius: 10px;
  background: var(--accent-soft);
  color: var(--on-accent-soft);
  font-size: 14px;
}
.reward-alert svg { flex-shrink: 0; color: var(--accent); }
.reward-alert .link-button, .discount-note .link-button { border: none; background: none; padding: 2px 0; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }

@keyframes order-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(154, 210, 208, 0); }
  30% { box-shadow: 0 0 0 6px rgba(154, 210, 208, 0.45); }
}
/* Columna vacia: una tarjeta apagada en lugar de un texto suelto. */
.order-card--empty {
  flex-direction: row;
  align-items: center;
  gap: 12px;
  opacity: 0.5;
  color: var(--text-muted);
  font-size: 14px;
}
.order-card--new { animation: order-pulse 0.9s ease-out 2; }
/* Tarjeta que entra en una columna de la cola; las demas se desplazan para hacerle sitio.
   Al salir desaparece sin mas (la misma tarjeta entra a la vez en la otra columna). */
.card-enter-active { transition: opacity 0.35s ease-out, transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1); }
.card-enter-from { opacity: 0; transform: translateY(-12px) scale(0.97); }
.card-move { transition: transform 0.35s cubic-bezier(0.2, 0.8, 0.2, 1); }
@media (prefers-reduced-motion: reduce) {
  .card-enter-active, .card-move { transition: none; }
}

/* Un boton por fila y a todo el ancho de la tarjeta: blancos grandes para tocar con prisa */
.order-actions { display: flex; flex-direction: column; align-items: stretch; gap: 8px; }
.reprint {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0px solid var(--border);
  border-radius: 6px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.reprint:hover, .reprint:focus-visible { border-color: var(--border-strong); color: var(--text); }
/* El lapiz de modificar, como el boton de reimprimir */
.card-edit {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.card-edit:hover:not(:disabled), .card-edit:focus-visible { color: var(--accent); }
.card-edit:disabled { opacity: 0.4; cursor: default; }
.edited-note { display: flex; align-items: center; gap: 6px; margin: 4px 0 0; color: var(--accent); font-size: 13.5px; font-weight: 600; }
/* La x de cancelar, como el boton de reimprimir pero en rojo al pasar por encima */
.card-cancel {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: 0px solid var(--border);
  border-radius: 6px;
  background: none;
  color: var(--text-muted);
  cursor: pointer;
}
.card-cancel:hover:not(:disabled), .card-cancel:focus-visible { border-color: var(--danger); color: var(--danger); }
.card-cancel:disabled { opacity: 0.4; cursor: default; }
/* Ultimos cobrados: tarjeta compacta (cabecera y productos, sin mas) */
.order-card--closed { padding-top: 10px; padding-bottom: 10px; }
.order-card--closed .order-head { margin-bottom: 4px; }
.order-card--closed .order-items { margin: 4px 0 0; }
/* El importe, en su linea bajo los productos y a la derecha, como el total de un ticket (al lado
   se pisaba con los precios de cada producto) */
.queue-cards .card-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; margin-top: 6px; }
/* Camara abajo a la izquierda, solo en el movil (en la tablet se suben desde «Fotos de productos») */
.card-media {
  display: none;
  margin-right: auto;
  width: 34px;
  height: 34px;
  margin-left: -4px;
  border: 1px solid var(--field-border);
  border-radius: 50%;
  background: none;
  color: var(--accent);
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
@media (max-width: 639px) {
  .card-media { display: flex; }
}
.card-media:hover { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.card-media:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.order-actions .button { width: 100%; min-height: 44px; padding-left: 16px; padding-right: 16px; }
/* En la cola: cobrar, servido y ticket en una sola fila, a partes iguales */
.order-actions--row { flex-direction: row; gap: 6px; }
.order-actions--row .button { flex: 1 1 0; min-width: 0; padding-left: 6px; padding-right: 6px; gap: 5px; }
.cancel-confirm {
  padding: 10px 12px;
  border-radius: 6px;
  border: 1px solid var(--danger);
  background: color-mix(in srgb, var(--danger) 8%, transparent);
}
.cancel-confirm p { margin: 0 0 10px; font-size: 14px; }
.nowrap { white-space: nowrap; }
.back-chevron {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  margin: -6px 0 -6px -8px;
  border: 1px solid transparent;
  border-radius: 50%;
  background: none;
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.back-chevron:hover:not(:disabled) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.back-chevron:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.back-chevron:disabled { opacity: 0.45; cursor: not-allowed; }
.assign-icon {
  width: 36px;
  height: 36px;
  border: 1px solid var(--field-border);
  border-radius: 50%;
  background: none;
  color: var(--accent);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.assign-icon:hover:not(:disabled) { border-color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); }
.assign-icon:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.assign-icon:disabled { opacity: 0.45; cursor: not-allowed; }
.danger-solid { background: var(--danger); border-color: var(--danger); color: var(--on-danger); }

.history-list { gap: 10px; }
/* Estado (entregado/cancelado) en la esquina superior derecha, alineado con el codigo */
.history-row { display: flex; align-items: stretch; justify-content: space-between; gap: 16px; }
.history-head { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 12px; }
.history-status { display: flex; flex-direction: column; align-items: flex-end; justify-content: space-between; gap: 8px; flex-shrink: 0; }
/* Importe del ticket: destacado, abajo a la derecha (historial y tarjetas de la cola) */
.ticket-total {
  font-family: var(--font-futura-text);
  font-size: 20px;
  font-weight: 900;
  line-height: 1;
  color: var(--text);
  white-space: nowrap;
}
.ticket-total--void { color: var(--text-muted); text-decoration: line-through; }
.history-meta { display: flex; flex-direction: column; gap: 3px; margin: 10px 0; }
.history-meta p { margin: 0; }
.history-people { display: flex; flex-wrap: wrap; gap: 2px 16px; font-size: 13.5px; }
.history-person { display: inline-flex; align-items: center; gap: 6px; }

.status-badge {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  padding: 4px 10px;
  border-radius: 999px;
  color: var(--bg);
}
.status-badge.status-ENTREGADO { background: var(--accent-strong); }
.status-badge.status-CANCELADO { background: var(--danger); }
</style>
