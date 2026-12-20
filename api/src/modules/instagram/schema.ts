export const instagramTypeDefs = /* GraphQL */ `
  """Estado de la cuenta de Instagram del local en «Redes sociales»."""
  type InstagramStatus {
    """Falta META_APP_ID, META_APP_SECRET o META_LOGIN_CONFIG_ID en el servidor."""
    configured: Boolean!
    connected: Boolean!
    username: String
    """Hasta cuando vale el acceso (null: no caduca o no conectada)."""
    expiresAt: String
    """Meta ya no acepta el acceso: gestion tiene que volver a conectar."""
    needsReconnect: Boolean!
    """El acceso incluye dejar comentarios (primer comentario); si no, hay que reconectar."""
    canComment: Boolean!
    """Ubicacion del local (pagina de Facebook con direccion) que se puede añadir; null si no hay."""
    locationName: String
    locationId: String
  }

  enum InstagramPostKind {
    """Foto, Reel o carrusel."""
    FEED
    """Historia: una foto o un video, sin texto."""
    STORY
  }

  input InstagramPublishInput {
    photoIds: [ID!]!
    kind: InstagramPostKind!
    caption: String
    """Se deja como comentario de la cuenta justo despues de publicar (no en historias)."""
    firstComment: String
    """Añade la ubicacion del local (no en historias)."""
    withLocation: Boolean
    """Reel: milisegundo del video que hace de portada."""
    coverOffsetMs: Int
  }

  enum InstagramPostStatus {
    PUBLICANDO
    PUBLICADA
    ERROR
  }

  """Foto o video del personal aprobado, que se puede publicar."""
  type InstagramMediaOption {
    id: ID!
    mediaType: ProductMediaType!
    url: String!
    posterUrl: String
    menuItemName: String!
    createdAt: String!
  }

  type InstagramPostItem {
    id: ID!
    kind: InstagramPostKind!
    caption: String!
    firstComment: String
    """La publicacion salio pero el primer comentario no."""
    commentError: String
    withLocation: Boolean!
    status: InstagramPostStatus!
    error: String
    permalink: String
    """Miniaturas de lo publicado (las fotos o el fotograma de los videos); vacias si ya no estan."""
    thumbnails: [String!]!
    staffName: String
    createdAt: String!
  }

  extend type Query {
    """Permiso «Redes sociales»."""
    instagramStatus: InstagramStatus!
    """Permiso «Redes sociales»: fotos y videos del personal aprobados, los mas recientes primero."""
    instagramMediaOptions: [InstagramMediaOption!]!
    """Permiso «Redes sociales»: las ultimas publicaciones."""
    instagramPosts: [InstagramPostItem!]!
  }

  extend type Mutation {
    """Gestion: direccion del inicio de sesion de Facebook para conectar la cuenta (valida 10 min)."""
    instagramConnectUrl: String!
    """Gestion: termina la conexion con lo que devuelve Facebook a /staff/instagram/callback."""
    connectInstagram(code: String!, state: String!): InstagramStatus!
    """Gestion: olvida la cuenta conectada (el token se borra)."""
    disconnectInstagram: InstagramStatus!
    """Gestion: ubicacion del local, por el id (o el enlace) de su pagina de Facebook; vacio la quita."""
    setInstagramLocation(page: String, name: String): InstagramStatus!
    """Permiso «Redes sociales»: publica 1 foto, 1 video (Reel), un carrusel de hasta 10 o una historia."""
    publishToInstagram(input: InstagramPublishInput!): InstagramPostItem!
  }
`;
