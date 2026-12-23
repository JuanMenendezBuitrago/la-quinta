import { env } from "../../config/env";

/**
 * Llamadas a la Graph API de Meta para Instagram (cuenta profesional conectada con el inicio de
 * sesion con Facebook para empresas). Documentacion: «Instagram Platform › Content Publishing».
 */
const GRAPH = "https://graph.facebook.com/v24.0";
const TIMEOUT_MS = 30_000;

export class GraphError extends Error {
  constructor(message: string, readonly code?: number, readonly status?: number) {
    super(message);
  }
  /** Token caducado, revocado o sin permiso: hay que volver a conectar la cuenta. */
  get tokenInvalid() {
    return this.code === 190 || this.code === 102;
  }
}

export function metaConfigured() {
  return !!(env.meta.appId && env.meta.appSecret && env.meta.loginConfigId);
}

/** Debe coincidir exactamente con la registrada en la app de Meta. */
export function redirectUri() {
  return `${env.publicSiteUrl}/staff/instagram/callback`;
}

export function loginDialogUrl(state: string) {
  const params = new URLSearchParams({
    client_id: env.meta.appId ?? "",
    config_id: env.meta.loginConfigId ?? "",
    redirect_uri: redirectUri(),
    response_type: "code",
    override_default_response_type: "true",
    state,
  });
  return `https://www.facebook.com/v24.0/dialog/oauth?${params}`;
}

async function call<T>(method: "GET" | "POST", path: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${GRAPH}/${path}`);
  const init: RequestInit = { method, signal: AbortSignal.timeout(TIMEOUT_MS) };
  if (method === "GET") {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  } else {
    init.body = new URLSearchParams(params);
  }
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new GraphError("No se pudo conectar con Instagram: prueba otra vez");
  }
  const body: any = await res.json().catch(() => ({}));
  if (!res.ok || body?.error) {
    const e = body?.error ?? {};
    // error_user_msg viene en el idioma de la cuenta y explica el problema (p. ej. formato de la foto).
    throw new GraphError(e.error_user_msg || e.message || `Instagram respondió con un error (${res.status})`, e.code, res.status);
  }
  return body as T;
}

/** Cambia el codigo del inicio de sesion por el token de acceso. */
export async function exchangeCode(code: string) {
  const data = await call<{ access_token: string }>("GET", "oauth/access_token", {
    client_id: env.meta.appId ?? "",
    client_secret: env.meta.appSecret ?? "",
    redirect_uri: redirectUri(),
    code,
  });
  return data.access_token;
}

/** Cuentas de Instagram que se eligieron al conectar y cuando caduca el token. */
export async function inspectToken(token: string) {
  const { data } = await call<{
    data: { is_valid: boolean; app_id: string; expires_at?: number; scopes?: string[]; granular_scopes?: { scope: string; target_ids?: string[] }[] };
  }>("GET", "debug_token", { input_token: token, access_token: `${env.meta.appId}|${env.meta.appSecret}` });
  if (!data.is_valid || data.app_id !== env.meta.appId) throw new GraphError("Meta no aceptó el acceso: vuelve a conectar la cuenta");
  const scope = (name: string) => data.granular_scopes?.find((s) => s.scope === name);
  const publish = scope("instagram_content_publish");
  if (!publish) throw new GraphError("Falta el permiso para publicar en Instagram: vuelve a conectar y acepta todos los permisos");
  // Con el token de usuario del sistema las cuentas elegidas se piden a /me/assigned_instagram_accounts;
  // los target_ids del token quedan de respaldo.
  let accounts: string[] = [];
  try {
    const assigned = await call<{ data?: { id: string }[] }>("GET", "me/assigned_instagram_accounts", { fields: "id", access_token: token });
    accounts = (assigned.data ?? []).map((a) => a.id);
  } catch (err) {
    console.warn("[instagram] assigned_instagram_accounts fallo:", err instanceof Error ? err.message : err);
  }
  if (accounts.length === 0) {
    accounts = [...new Set((data.granular_scopes ?? []).filter((s) => s.scope.startsWith("instagram")).flatMap((s) => s.target_ids ?? []))];
  }
  if (accounts.length === 0) {
    // Sin token ni secretos: solo los nombres de permiso y cuantas cuentas trae cada uno.
    console.warn("[instagram] sin cuentas; permisos del token:", JSON.stringify((data.granular_scopes ?? []).map((s) => ({ scope: s.scope, targets: s.target_ids?.length ?? null }))));
  }
  const scopes = [...new Set([...(data.scopes ?? []), ...(data.granular_scopes ?? []).map((s) => s.scope)])];
  return { accounts, scopes, expiresAt: data.expires_at ? new Date(data.expires_at * 1000) : null };
}

export async function igUsername(igUserId: string, token: string) {
  const data = await call<{ username: string }>("GET", igUserId, { fields: "username", access_token: token });
  return data.username;
}

/** Foto de perfil de la cuenta (direccion temporal de Meta); null si no tiene. */
export async function profilePicture(igUserId: string, token: string) {
  const data = await call<{ profile_picture_url?: string }>("GET", igUserId, { fields: "profile_picture_url", access_token: token });
  return data.profile_picture_url?.startsWith("https://") ? data.profile_picture_url : null;
}

export type MediaInput = { kind: "IMAGE" | "VIDEO"; url: string };

export type ContainerOptions = {
  caption?: string;
  carouselItem?: boolean;
  /** Historia en vez de publicacion (sin texto ni ubicacion: Instagram no los admite). */
  story?: boolean;
  /** Pagina de Facebook con direccion. */
  locationId?: string;
  /** Reel: milisegundo del video que hace de portada. */
  thumbOffsetMs?: number;
};

/** Crea el contenedor de una foto o un video (Reel si va solo, elemento si es de un carrusel, o historia). */
export async function createContainer(igUserId: string, token: string, media: MediaInput, opts: ContainerOptions) {
  const params: Record<string, string> = { access_token: token };
  if (media.kind === "IMAGE") params.image_url = media.url;
  else params.video_url = media.url;
  if (opts.story) params.media_type = "STORIES";
  else if (media.kind === "VIDEO") params.media_type = opts.carouselItem ? "VIDEO" : "REELS";
  if (opts.carouselItem) params.is_carousel_item = "true";
  if (!opts.story && !opts.carouselItem) {
    if (opts.caption) params.caption = opts.caption;
    if (opts.locationId) params.location_id = opts.locationId;
    if (media.kind === "VIDEO" && opts.thumbOffsetMs != null) params.thumb_offset = String(Math.round(opts.thumbOffsetMs));
  }
  const { id } = await call<{ id: string }>("POST", `${igUserId}/media`, params);
  return id;
}

export async function createCarousel(igUserId: string, token: string, children: string[], caption: string, locationId?: string) {
  const params: Record<string, string> = { access_token: token, media_type: "CAROUSEL", children: children.join(",") };
  if (caption) params.caption = caption;
  if (locationId) params.location_id = locationId;
  const { id } = await call<{ id: string }>("POST", `${igUserId}/media`, params);
  return id;
}

/** Espera a que Instagram termine de descargar y procesar el contenedor (los videos tardan). */
export async function waitContainer(containerId: string, token: string, timeoutMs = 5 * 60_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const data = await call<{ status_code: string; status?: string }>("GET", containerId, { fields: "status_code,status", access_token: token });
    if (data.status_code === "FINISHED" || data.status_code === "PUBLISHED") return;
    if (data.status_code === "ERROR" || data.status_code === "EXPIRED") {
      throw new GraphError(`Instagram no pudo procesar el archivo${data.status ? ` (${data.status})` : ""}`);
    }
    if (Date.now() > until) throw new GraphError("Instagram tarda demasiado en procesar el vídeo: prueba otra vez más tarde");
    await new Promise((r) => setTimeout(r, 4000));
  }
}

export async function publishContainer(igUserId: string, token: string, containerId: string) {
  const { id } = await call<{ id: string }>("POST", `${igUserId}/media_publish`, { creation_id: containerId, access_token: token });
  return id;
}

export async function mediaPermalink(mediaId: string, token: string) {
  const data = await call<{ permalink?: string }>("GET", mediaId, { fields: "permalink", access_token: token });
  return data.permalink ?? null;
}

type RawMedia = { media_type?: string; media_url?: string; thumbnail_url?: string };

/** Imagen de una publicacion: la foto, la portada del video o la del primer elemento del carrusel. */
function mediaImage(m: RawMedia & { children?: { data?: RawMedia[] } }): string | null {
  if (m.media_type === "VIDEO") return m.thumbnail_url ?? null;
  const first = m.media_type === "CAROUSEL_ALBUM" ? m.children?.data?.[0] : undefined;
  return (first && mediaImage(first)) || m.media_url || null;
}

/**
 * Ultima publicacion de la cuenta (las historias no vienen aqui). Se piden varias porque Meta no da la
 * imagen de algunas (p. ej. con musica con derechos): vale la mas reciente que la tenga.
 */
export async function latestMedia(igUserId: string, token: string) {
  const { data } = await call<{
    data?: (RawMedia & { id: string; caption?: string; permalink?: string; timestamp?: string; children?: { data?: RawMedia[] } })[];
  }>("GET", `${igUserId}/media`, {
    fields: "id,caption,media_type,media_url,thumbnail_url,permalink,timestamp,children{media_type,media_url,thumbnail_url}",
    limit: "5",
    access_token: token,
  });
  for (const m of data ?? []) {
    const imageUrl = mediaImage(m);
    if (!imageUrl?.startsWith("https://") || !m.permalink?.startsWith("https://www.instagram.com/")) continue;
    return {
      id: m.id,
      caption: (m.caption ?? "").trim(),
      permalink: m.permalink,
      imageUrl,
      isVideo: m.media_type === "VIDEO",
      publishedAt: m.timestamp ? new Date(m.timestamp) : new Date(),
    };
  }
  return null;
}

/** Comentario de la propia cuenta en una publicacion (necesita instagram_manage_comments). */
export async function postComment(mediaId: string, token: string, message: string) {
  const { id } = await call<{ id: string }>("POST", `${mediaId}/comments`, { message, access_token: token });
  return id;
}

/** Id y nombre de una pagina de Facebook (para la ubicacion); null si Meta no deja leerla. */
export async function pageInfo(pageRef: string, token: string) {
  try {
    const data = await call<{ id: string; name?: string }>("GET", encodeURIComponent(pageRef), { fields: "id,name", access_token: token });
    return { id: data.id, name: data.name ?? null };
  } catch {
    return null;
  }
}
