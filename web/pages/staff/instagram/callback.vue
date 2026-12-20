<template>
  <!-- Vuelta del inicio de sesion de Facebook al conectar Instagram (URL registrada en la app de
       Meta). Solo deja el codigo para «Redes sociales», que termina la conexion con la sesion del
       panel (ver SocialMediaPanel.vue), y lleva alli. -->
  <main class="container">
    <p class="muted">Volviendo a «Redes sociales»…</p>
  </main>
</template>

<script setup lang="ts">
useHead({ title: "Conectando Instagram", meta: [{ name: "robots", content: "noindex" }] });

onMounted(() => {
  const params = new URLSearchParams(window.location.search);
  const error = params.get("error_description") || (params.get("error") ? "Se canceló la conexión con Instagram" : null);
  sessionStorage.setItem(
    "lq-instagram-callback",
    JSON.stringify({ code: params.get("code"), state: params.get("state"), error })
  );
  // replace: que «atrás» no vuelva a esta pagina con el codigo ya usado.
  navigateTo("/staff?s=redes", { replace: true });
});
</script>
