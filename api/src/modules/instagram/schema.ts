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
    caption: String!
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
    """Permiso «Redes sociales»: publica 1 foto, 1 video (Reel) o un carrusel de hasta 10."""
    publishToInstagram(photoIds: [ID!]!, caption: String!): InstagramPostItem!
  }
`;
