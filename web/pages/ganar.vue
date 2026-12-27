<template>
  <!-- Como se ganan sellos, para los clientes; pareja de /canjear. Las cifras y la regla salen de
       Configuracion, igual que en «Mi cuenta». Lo que suma y lo que no es lo de
       api/src/modules/loyalty/listeners.ts (pedidos) y redemption.ts (fotos). -->
  <main class="container page-earn">
    <header class="hero">
      <p class="eyebrow">Tarjeta de sellos</p>
      <h1>Cómo ganar sellos</h1>
      <p class="lead">
        Cada visita suma. Con {{ threshold }} sellos tu tarjeta está llena y {{ rewardLabel }} corre por
        nuestra cuenta.
      </p>
    </header>

    <ol class="steps">
      <li class="card step">
        <span class="step-icon" aria-hidden="true"><UserPlus :size="20" /></span>
        <div>
          <h2>1. Crea tu cuenta</h2>
          <p>
            Entra en <NuxtLink to="/cuenta">Mi cuenta</NuxtLink> con tu email. Sin contraseñas: te enviamos
            un código para entrar.
          </p>
          <p>Ahí tienes tu <strong>código de cliente</strong> y tu tarjeta de sellos.</p>
        </div>
      </li>

      <li class="card step">
        <span class="step-icon" aria-hidden="true"><Coffee :size="20" /></span>
        <div>
          <h2>2. Pide y di tu código</h2>
          <p>{{ stampsRuleText || "Ganas sellos con tus pedidos." }}</p>
          <p>
            En la barra, di tu código de cliente al pedir<template v-if="customerOrdering">, o haz el pedido
            desde la web con tu cuenta y no tienes que decir nada</template>. Un pedido sin tu código no suma
            sellos.
          </p>
        </div>
      </li>

      <li class="card step">
        <span class="step-icon" aria-hidden="true"><Stamp :size="20" /></span>
        <div>
          <h2>3. Los sellos llegan solos</h2>
          <p>
            Se suman a tu tarjeta cuando el pedido está entregado y pagado. En
            <NuxtLink to="/cuenta">Mi cuenta</NuxtLink> ves cada sello y de qué producto viene.
          </p>
        </div>
      </li>

      <li v-if="maxPhotoStamps !== 0" class="card step step--photo">
        <span class="step-icon" aria-hidden="true"><Camera :size="20" /></span>
        <div>
          <h2>4. Ponle cara a la carta y gana otro sello</h2>
          <p>
            Psst… en nuestra carta hay productos sin foto y otros con una hecha por una IA que nunca ha
            probado un café. Tú sí, y lo tienes delante.
          </p>
          <p>
            Antes del primer sorbo (o mordisco), hazle una foto y mándanosla: pulsa
            <strong>«Hacer foto»</strong> si te sale el aviso en la carta, o
            <strong>«Envíanos una foto de tu pedido»</strong> en <NuxtLink to="/cuenta">Mi cuenta</NuxtLink>.
            Si la publicamos, saldrá en la carta con tu nombre y
            <strong>te llevas un sello</strong><template v-if="maxPhotoStamps !== null"> (hasta {{ maxPhotoStamps }} por tarjeta)</template>.
          </p>
          <p>
            No hace falta saber de fotografía: con buena luz y hambre basta. ¿Hiciste veinte del mismo café?
            Te entendemos, pero es un sello por producto y pedido.
          </p>
        </div>
      </li>
    </ol>

    <section class="card notes">
      <h2>Bueno saber</h2>
      <ul>
        <li v-if="settings?.stampsMode === 'IMPORTE'">
          <strong>Cuenta lo que pagas en productos.</strong> Ya con los descuentos aplicados y sin el recargo
          por empaque.
        </li>
        <li>
          <strong>Lo que te llevas gratis no suma.</strong> En el pedido en el que canjeas tu tarjeta, el
          producto de regalo no da sello; el resto del pedido sí.
        </li>
        <li>
          <strong>Con la tarjeta llena no se suman más.</strong> Ni de pedidos ni de fotos, así que te
          conviene <NuxtLink to="/canjear">canjearla</NuxtLink> en tu siguiente visita.
        </li>
        <li><strong>Un pedido cancelado no suma sellos.</strong></li>
        <li v-if="maxPhotoStamps !== 0">
          <strong>Si luego retiras una foto ya publicada,</strong> el sello que te dio se queda en tu tarjeta.
        </li>
      </ul>
    </section>

    <p class="cta">
      <NuxtLink to="/cuenta" class="button">Ver mi tarjeta</NuxtLink>
      <NuxtLink to="/canjear" class="button secondary">Cómo canjearla</NuxtLink>
    </p>
  </main>
</template>

<script setup lang="ts">
import { usePageSeo } from "~/composables/useSeo";
import { Camera, Coffee, Stamp, UserPlus } from "lucide-vue-next";
import {
  SITE_SETTINGS_QUERY,
  type SiteSettings,
  useCustomerOrdering,
  useMaxPhotoStamps,
  useRewardLabel,
  useRewardThreshold,
  useStampsRuleText,
} from "~/composables/useSiteSettings";

const threshold = useRewardThreshold();
const rewardLabel = useRewardLabel();
const stampsRuleText = useStampsRuleText();
const maxPhotoStamps = useMaxPhotoStamps();
const customerOrdering = useCustomerOrdering();

const { result } = useQuery<{ siteSettings: SiteSettings }>(SITE_SETTINGS_QUERY);
const settings = computed(() => result.value?.siteSettings);

usePageSeo("Cómo ganar sellos", "Cómo sumar sellos en la tarjeta de La Quintaesencia, café de especialidad en Medellín, y llevarte un café de cortesía.");
</script>

<style scoped>
.page-earn { max-width: 720px; padding-bottom: 60px; }
.hero { margin-bottom: 24px; }
.hero h1 { margin: 4px 0 10px; }
.lead { font-size: 16px; line-height: 1.55; color: var(--text-muted); margin: 0; }

.steps { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.step { display: flex; gap: 14px; align-items: flex-start; }
.step-icon {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 38px;
  height: 38px;
  border-radius: 50%;
  background: var(--accent-soft);
  color: var(--accent-strong);
}
/* El de las fotos, destacado: mismo verde y borde discontinuo que las casillas sin foto de la carta */
.step--photo { background: var(--accent-soft); border: 1.5px dashed var(--accent); color: var(--on-accent-soft); }
.step--photo .step-icon { background: var(--accent); color: var(--bg); }
h2 { font-size: 17px; margin: 0 0 6px; }
p, li { font-size: 14.5px; line-height: 1.6; }
.step p { margin: 0 0 6px; }
.step p:last-child { margin-bottom: 0; }
.step a, .notes a { color: inherit; text-decoration: underline; }

.notes { margin-top: 20px; }
.notes ul { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.cta { margin-top: 24px; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.cta .button { text-decoration: none; display: inline-flex; }
</style>
