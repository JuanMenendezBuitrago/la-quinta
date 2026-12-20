import { shrinkImage } from "~/composables/useImageResize";

/** Los mismos limites que la API (photos/video.ts). */
export const MAX_VIDEO_SECONDS = 60;
export const MAX_VIDEO_MB = 200;

/**
 * Subida de una foto o un video de un producto hecho por alguien del personal (/uploads/staff-photo
 * y /uploads/staff-video). Entra pendiente y gestion lo revisa en «Fotos de productos». La usan
 * «Fotos de productos» del personal (StaffProductPhotos.vue) y la camara de las tarjetas de la cola.
 */
export function useStaffMediaUpload() {
  const config = useRuntimeConfig();
  const token = useCookie("lq_auth_token");
  const uploadingId = ref("");
  const progress = ref<number | null>(null);
  const uploadsBase = () => String(config.public.graphqlHttp).replace(/\/graphql\/?$/, "");

  /** Duracion de un video del dispositivo (null si el navegador no la sabe leer: lo comprueba la API). */
  function videoDuration(file: File) {
    return new Promise<number | null>((resolve) => {
      const el = document.createElement("video");
      const url = URL.createObjectURL(file);
      const done = (value: number | null) => {
        URL.revokeObjectURL(url);
        resolve(value);
      };
      el.preload = "metadata";
      el.onloadedmetadata = () => done(Number.isFinite(el.duration) ? el.duration : null);
      el.onerror = () => done(null);
      el.src = url;
    });
  }

  /** Sube el video con XMLHttpRequest para ir mostrando el porcentaje (fetch no lo da). */
  function sendVideo(product: { id: string }, file: File) {
    return new Promise<void>((resolve, reject) => {
      const body = new FormData();
      body.append("menuItemId", product.id);
      body.append("file", file, file.name || "video.mp4");
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${uploadsBase()}/uploads/staff-video`);
      if (token.value) xhr.setRequestHeader("Authorization", `Bearer ${token.value}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) progress.value = Math.min(99, Math.round((e.loaded / e.total) * 100));
      };
      xhr.onload = () => {
        let data: any = {};
        try {
          data = JSON.parse(xhr.responseText);
        } catch {}
        if (xhr.status >= 200 && xhr.status < 300) resolve();
        else reject(new Error(data.error ?? (xhr.status === 413 ? `El vídeo es demasiado grande (máximo ${MAX_VIDEO_MB} MB)` : "No se pudo subir el vídeo")));
      };
      xhr.onerror = () => reject(new Error("Se cortó la conexión al subir el vídeo"));
      xhr.send(body);
    });
  }

  async function uploadVideo(product: { id: string; name: string }, file: File) {
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) throw new Error(`El vídeo es demasiado grande (máximo ${MAX_VIDEO_MB} MB)`);
    const duration = await videoDuration(file);
    if (duration != null && duration > MAX_VIDEO_SECONDS + 1) throw new Error(`El vídeo dura demasiado (máximo ${MAX_VIDEO_SECONDS} segundos): recórtalo y vuelve a subirlo`);
    progress.value = 0;
    await sendVideo(product, file);
    return `Vídeo de ${product.name} enviado: se está procesando y después gestión lo revisará.`;
  }

  async function uploadPhoto(product: { id: string; name: string }, file: File) {
    let photo: Blob;
    try {
      photo = await shrinkImage(file);
    } catch {
      throw new Error("No se pudo leer la foto: prueba con otra");
    }
    const body = new FormData();
    body.append("menuItemId", product.id);
    body.append("file", photo, "foto.jpg");
    const res = await fetch(`${uploadsBase()}/uploads/staff-photo`, {
      method: "POST",
      headers: token.value ? { Authorization: `Bearer ${token.value}` } : {},
      body,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? "No se pudo subir la foto");
    return `Foto de ${product.name} enviada: gestión la revisará antes de ponerla en la carta.`;
  }

  /**
   * Sube el archivo elegido en un <input type="file"> (y lo vacia para poder elegir el mismo otra
   * vez). Devuelve el aviso para la persona, o null si no habia archivo o ya habia otra subida.
   * Lanza un Error con el mensaje si falla.
   */
  async function uploadFromInput(product: { id: string; name: string }, event: Event): Promise<string | null> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || uploadingId.value) return null;
    uploadingId.value = product.id;
    try {
      return file.type.startsWith("video/") ? await uploadVideo(product, file) : await uploadPhoto(product, file);
    } finally {
      uploadingId.value = "";
      progress.value = null;
    }
  }

  return { uploadingId, progress, uploadFromInput };
}
