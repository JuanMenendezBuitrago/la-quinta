export default defineNuxtConfig({
  compatibilityDate: "2024-09-01",
  devtools: { enabled: true },

  modules: ["@nuxtjs/apollo", "@vite-pwa/nuxt"],

  runtimeConfig: {
    public: {
      // Direccion publica de la web: canonical, Open Graph y datos para buscadores (useSeo.ts).
      siteUrl: process.env.NUXT_PUBLIC_SITE_URL || "https://laquintaesencia.cafe",
      graphqlHttp: process.env.NUXT_PUBLIC_GRAPHQL_HTTP || "http://localhost:4000/graphql",
      graphqlWs: process.env.NUXT_PUBLIC_GRAPHQL_WS || "ws://localhost:4000/graphql",
      // Zona horaria de la tienda: en ella se eligen y muestran las horas de recogida.
      storeTimeZone: process.env.NUXT_PUBLIC_STORE_TIME_ZONE || "America/Bogota",
    },
  },

  apollo: {
    autoImports: true,
    clients: {
      default: {
        // httpEndpoint: usado por el servidor (SSR), debe resolver dentro de la red de Docker.
        // browserHttpEndpoint: usado por el navegador, debe resolver desde el host.
        httpEndpoint: process.env.GRAPHQL_HTTP_INTERNAL || process.env.NUXT_PUBLIC_GRAPHQL_HTTP || "http://localhost:4000/graphql",
        browserHttpEndpoint: process.env.NUXT_PUBLIC_GRAPHQL_HTTP || "http://localhost:4000/graphql",
        wsEndpoint: process.env.NUXT_PUBLIC_GRAPHQL_WS || "ws://localhost:4000/graphql",
        tokenName: "lq_auth_token",
        tokenStorage: "cookie",
        // Tuneles (ngrok) y proxies pueden dejar la conexion a medias sin cerrarla del todo:
        // el cliente cree que sigue conectado pero ya no le llega nada. Con este ping cada
        // 10s, si no hay respuesta el cliente lo detecta y reconecta solo.
        wsLinkOptions: { keepAlive: 10000 },
      },
    },
  },

  // Las fotos subidas viven en la API; con esta ruta tambien se ven cuando se entra directo
  // por :3000 (sin nginx) usando rutas relativas /uploads/...
  routeRules: {
    "/graphql": { proxy: `${process.env.API_INTERNAL_URL || "http://api:4000"}/graphql` },
    "/uploads/**": { proxy: `${process.env.API_INTERNAL_URL || "http://api:4000"}/uploads/**` },
  },

  pwa: {
    // "prompt": la version nueva espera a que se recargue (aviso en UpdateBanner, que tambien
    // recarga sola si la pantalla esta sin usar). Con "autoUpdate" recargaba sin avisar, incluso
    // a mitad de un pedido.
    registerType: "prompt",
    // Una SPA abierta todo el dia no navega y el navegador no buscaria el service worker nuevo:
    // se pregunta cada 5 minutos (en segundos).
    client: { periodicSyncForUpdates: 300 },
    manifest: {
      name: "La Quinta",
      short_name: "La Quinta",
      lang: "es",
      description: "Carta, pedidos para recoger y tarjeta de fidelización de La Quinta",
      theme_color: "#a85b2a",
      background_color: "#1c1712",
      display: "standalone",
      // Logo «la5ta» sobre el fondo oscuro, dentro de la zona segura (80 % central): sirven tambien
      // como "maskable" (Android los recorta en circulo o con esquinas redondeadas).
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    workbox: {
      navigateFallback: "/",
      globPatterns: ["**/*.{js,css,html,png,svg,ico}"],
    },
  },

  // JS y CSS ya comprimidos en la imagen (gzip y brotli): el nginx del VPS solo comprime el HTML.
  nitro: { compressPublicAssets: true },

  app: {
    head: {
      htmlAttrs: { lang: "es-CO" },
      title: "La Quintaesencia · Café de especialidad en Medellín",
      // Sin zoom: evita que se amplíe la página por accidente (pellizco o doble toque) en la tablet y el móvil
      viewport: "width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no",
      meta: [
        { name: "description", content: "Café de especialidad en La Candelaria, Medellín: carta con precios, horario y tarjeta de sellos de La Quintaesencia." },
        // Nombre corto al añadirla a la pantalla de inicio del iPhone (si no, usaria el titulo).
        { name: "apple-mobile-web-app-title", content: "La Quinta" },
      ],
      link: [
        { rel: "icon", type: "image/png", href: "/favicon.png" },
        { rel: "apple-touch-icon", sizes: "180x180", href: "/icons/apple-touch-icon.png" },
      ],
    },
  },

  css: ["~/assets/main.css"],
});
