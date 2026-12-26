import http from "http";
import express from "express";
import path from "path";
import cors from "cors";
import bodyParser from "body-parser";
import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express5";
import { ApolloServerPluginDrainHttpServer } from "@apollo/server/plugin/drainHttpServer";
import { WebSocketServer } from "ws";
import { useServer } from "graphql-ws/lib/use/ws";

import { env } from "./config/env";
import { connectMongo } from "./config/db";
import { schema } from "./graphql/schema";
import { buildHttpContext, buildWsContext, GraphQLContext } from "./graphql/context";
import { registerLoyaltyListeners } from "./modules/loyalty/listeners";
import { registerInventoryListeners } from "./modules/inventory/listeners";
import { registerSheetsListeners } from "./modules/sheets/listeners";
import { backfillCompletedOrders, backfillOrderCodes, backfillRedemptions, backfillStatusHistory } from "./modules/orders/model";
import { markInterruptedCampaigns } from "./modules/newsletter/model";
import { seedHeroSlidesOnce } from "./modules/hero/model";
import { backfillEmailKeys } from "./modules/users/emailKey";
import { ensureCoffeeProcesses } from "./modules/coffee/model";
import { fixNegativeStock } from "./modules/inventory/stock";
import { backfillMenuTimestamps, backfillRealPhotos } from "./modules/menu/model";
import { seedPairingsOnce } from "./modules/menu/pairings-seed";
import { PHOTO_DIR, uploadsRouter, UPLOAD_DIR } from "./modules/uploads/router";
import { serveWebp } from "./modules/uploads/webp";
import { markInterruptedVideos } from "./modules/photos/video";
import { markInterruptedPosts } from "./modules/instagram/publish";
import { startLatestPostScheduler } from "./modules/instagram/latest";
import { ensureInitialPriceList } from "./modules/pricing/history";
import { startPriceListScheduler } from "./modules/pricing/apply";

async function main() {
  await connectMongo();
  await backfillOrderCodes();
  await backfillCompletedOrders();
  await backfillStatusHistory();
  await backfillRedemptions();
  await backfillEmailKeys();
  await markInterruptedCampaigns();
  await seedHeroSlidesOnce();
  await ensureCoffeeProcesses();
  await fixNegativeStock();
  await backfillRealPhotos();
  await backfillMenuTimestamps();
  await seedPairingsOnce();
  await ensureInitialPriceList();
  await markInterruptedVideos(PHOTO_DIR);
  await markInterruptedPosts();
  registerLoyaltyListeners();
  startPriceListScheduler();
  startLatestPostScheduler();
  registerInventoryListeners();
  await registerSheetsListeners();

  const app = express();
  const httpServer = http.createServer(app);

  // Cabeceras de seguridad de todas las respuestas de la API (las de las paginas las pone la web,
  // web/server/plugins/security-headers.ts). Sin X-Powered-By: no hace falta anunciar que es Express.
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    if (env.nodeEnv === "production") res.setHeader("Strict-Transport-Security", "max-age=31536000");
    next();
  });

  // CORS: en produccion la web llama a la API desde su mismo dominio (/graphql, /uploads), asi que
  // solo hace falta permitir ese origen (con y sin www). En desarrollo la web (:3000) llama a la
  // API (:4000) desde otro puerto, o desde la IP de la red local: ahi se permite cualquiera.
  const siteOrigin = new URL(env.publicSiteUrl);
  const altHost = siteOrigin.hostname.startsWith("www.") ? siteOrigin.hostname.slice(4) : `www.${siteOrigin.hostname}`;
  const allowedOrigins = [siteOrigin.origin, `${siteOrigin.protocol}//${altHost}${siteOrigin.port ? `:${siteOrigin.port}` : ""}`];
  const corsPolicy = cors({ origin: env.nodeEnv === "production" ? allowedOrigins : true });

  // --- Subscriptions (websocket) ---
  const wsServer = new WebSocketServer({ server: httpServer, path: "/graphql" });
  const serverCleanup = useServer(
    {
      schema,
      context: async (ctx) => buildWsContext(ctx.connectionParams ?? {}),
    },
    wsServer
  );

  // --- Queries / mutations (http) ---
  const apolloServer = new ApolloServer<GraphQLContext>({
    schema,
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      {
        async serverWillStart() {
          return {
            async drainServer() {
              await serverCleanup.dispose();
            },
          };
        },
      },
    ],
  });

  await apolloServer.start();

  app.use(
    "/graphql",
    corsPolicy,
    bodyParser.json(),
    expressMiddleware(apolloServer, {
      context: async ({ req }: { req: express.Request }) => buildHttpContext(req),
    })
  );

  // Archivos privados (p. ej. los de proveedores): nunca como estaticos, solo por su endpoint con
  // sesion (ver modules/uploads/router.ts). Va antes del static para que este no llegue a verlos.
  // Se mira la ruta ya decodificada (el static decodifica "%70rivate" a "private") y normalizada.
  app.use("/uploads", (req, res, next) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(req.path);
    } catch {
      res.status(400).end();
      return;
    }
    // normalize: "/./private" o "/x/../private" tambien son la carpeta privada.
    if (/^\/*private(\/|$)/i.test(path.posix.normalize(decoded.replace(/\\/g, "/")))) {
      res.status(404).end();
      return;
    }
    next();
  });

  // Archivos subidos: solo se sirven como imagenes. Si alguien colara otra cosa (el tipo se mira por
  // lo que declara el navegador), con esta politica no se ejecutaria nada al abrirlo.
  app.use(
    "/uploads",
    corsPolicy,
    serveWebp(UPLOAD_DIR),
    express.static(UPLOAD_DIR, {
      setHeaders: (res, filePath) => {
        res.setHeader("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
        // Fotos de la carta (sueltas en uploads/, y sus copias en uploads/webp/): nombre unico (uuid) que
        // no cambia, asi que el navegador no las vuelve a pedir. Las de las otras subcarpetas (clientes,
        // avatares...) no: al rechazar una foto, su direccion tiene que dejar de funcionar.
        const dir = path.dirname(filePath);
        const isMenuPhoto = dir === path.resolve(UPLOAD_DIR) || dir === path.resolve(UPLOAD_DIR, "webp");
        if (isMenuPhoto) res.setHeader("Cache-Control", "public, max-age=2592000, immutable");
      },
    })
  );
  app.use("/uploads", corsPolicy, uploadsRouter);

  app.get("/health", (_req, res) => res.json({ status: "ok" }));

  httpServer.listen(env.port, () => {
    // eslint-disable-next-line no-console
    console.log(`[api] GraphQL listo en http://localhost:${env.port}/graphql`);
    // eslint-disable-next-line no-console
    console.log(`[api] Subscriptions en ws://localhost:${env.port}/graphql`);
  });
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error("[api] error fatal al arrancar:", err);
  process.exit(1);
});
