<template>
  <!-- Como se canjea la tarjeta llena, para los clientes. Las cifras (sellos, recompensa, como se
       ganan) salen de Configuracion, igual que en «Mi cuenta». El codigo de canje y sus reglas
       (5 min, un solo uso, 5 intentos) son los de api/src/modules/loyalty/redeemCode.ts. -->
  <main class="container page-redeem">
    <header class="hero">
      <p class="eyebrow">Tarjeta de sellos</p>
      <h1>Cómo canjear tu tarjeta llena</h1>
      <p class="lead">
        Con {{ threshold }} sellos tu tarjeta está llena y {{ rewardLabel }} corre por nuestra cuenta.
        Se canjea en el local, en un minuto, con tu móvil.
      </p>
    </header>

    <ol class="steps">
      <li class="card step">
        <span class="step-icon" aria-hidden="true"><Stamp :size="20" /></span>
        <div>
          <h2>1. Llena tu tarjeta</h2>
          <p>
            {{ stampsRuleText || "Ganas sellos con tus pedidos." }}
            <template v-if="maxPhotoStamps !== 0">
              Si publicamos en la carta la foto que nos envías de tu pedido, te sumamos uno más<template v-if="maxPhotoStamps !== null"> (hasta {{ maxPhotoStamps }} por tarjeta)</template>.
            </template>
            Para que se sumen, di tu código de cliente al pedir o haz el pedido con tu cuenta.
          </p>
          <p>Cuando llegues a {{ threshold }}, en <NuxtLink to="/cuenta">Mi cuenta</NuxtLink> verás «¡Tienes {{ rewardLabel }} gratis!».</p>
        </div>
      </li>

      <li class="card step">
        <span class="step-icon" aria-hidden="true"><Coffee :size="20" /></span>
        <div>
          <h2>2. Ven al local y pide</h2>
          <p v-if="rewardProduct">
            La recompensa es <strong>{{ rewardLabel }}</strong>: pídelo en la barra como siempre, solo o con
            más cosas.
          </p>
          <p v-else>
            Pide en la barra lo que quieras, solo o con más cosas, y di que quieres canjear tu tarjeta.
          </p>
          <p>El canje se hace en el local, al pedir. Trae el móvil: lo necesitas para el paso siguiente.</p>
        </div>
      </li>

      <li class="card step">
        <span class="step-icon" aria-hidden="true"><Smartphone :size="20" /></span>
        <div>
          <h2>3. Genera tu código de canje</h2>
          <p>
            Entra en <NuxtLink to="/cuenta">Mi cuenta</NuxtLink> y pulsa <strong>«Canjear en el local»</strong>.
            Te aparece un código de 6 cifras.
          </p>
          <p>Dura 5 minutos: si caduca antes de que te atiendan, pulsa «Generar otro código».</p>
        </div>
      </li>

      <li class="card step">
        <span class="step-icon" aria-hidden="true"><Gift :size="20" /></span>
        <div>
          <h2>4. Dile el código a quien te atiende</h2>
          <p>
            Lo comprueba en la caja y {{ rewardLabel }} te sale gratis en el ticket.
            Tu tarjeta vuelve a empezar y desde ese momento vuelves a sumar sellos.
          </p>
        </div>
      </li>
    </ol>

    <section class="card notes">
      <h2>Bueno saber</h2>
      <ul>
        <li>
          <strong>Por qué un código y no tu código de cliente.</strong> Tu código de cliente sirve para sumar
          sellos y cualquiera podría saberlo. El de canje solo lo puedes generar tú, desde tu cuenta, así
          que nadie puede llevarse tu recompensa.
        </li>
        <li><strong>Vale una sola vez.</strong> Tras 5 intentos con un código equivocado se anula y hay que generar otro.</li>
        <li>
          <strong>Mientras no la canjees, la tarjeta no suma.</strong> Con la tarjeta llena no se añaden más
          sellos, así que te conviene canjearla en tu siguiente visita.
        </li>
        <li><strong>Si se cancela el pedido</strong> en el que la canjeaste, te devolvemos los sellos.</li>
        <li>
          <strong>¿Sin móvil o sin batería?</strong> Sin el código no podemos aplicar el canje: guárdalo para
          tu próxima visita, tus sellos no se pierden.
        </li>
      </ul>
    </section>

    <p class="cta">
      <NuxtLink to="/cuenta" class="button">Ver mi tarjeta</NuxtLink>
    </p>
  </main>
</template>

<script setup lang="ts">
import { usePageSeo } from "~/composables/useSeo";
import { Coffee, Gift, Smartphone, Stamp } from "lucide-vue-next";
import { useMaxPhotoStamps, useRewardLabel, useRewardProduct, useRewardThreshold, useStampsRuleText } from "~/composables/useSiteSettings";

const threshold = useRewardThreshold();
const rewardLabel = useRewardLabel();
const rewardProduct = useRewardProduct();
const stampsRuleText = useStampsRuleText();
const maxPhotoStamps = useMaxPhotoStamps();

usePageSeo("Cómo canjear tu tarjeta de sellos", "Tarjeta de sellos llena: así se canjea la recompensa en La Quintaesencia, café de especialidad en La Candelaria, Medellín.");
</script>

<style scoped>
.page-redeem { max-width: 720px; padding-bottom: 60px; }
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
h2 { font-size: 17px; margin: 0 0 6px; }
p, li { font-size: 14.5px; line-height: 1.6; }
.step p { margin: 0 0 6px; }
.step p:last-child { margin-bottom: 0; }
.step a { color: inherit; text-decoration: underline; }

.notes { margin-top: 20px; }
.notes ul { margin: 0; padding-left: 20px; display: flex; flex-direction: column; gap: 8px; }
.cta { margin-top: 24px; text-align: center; }
.cta .button { text-decoration: none; display: inline-flex; }
</style>
