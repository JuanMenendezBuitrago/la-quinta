export const photosTypeDefs = /* GraphQL */ `
  enum ProductPhotoStatus {
    PENDIENTE
    APROBADA
    RECHAZADA
  }

  enum ProductMediaType {
    FOTO
    """Solo del personal. url: MP4 (H.264); posterUrl: un fotograma para las miniaturas."""
    VIDEO
  }

  """Foto de un cliente aprobada, para la ficha del producto en la carta."""
  type ProductPhoto {
    id: ID!
    url: String!
    mediaType: ProductMediaType!
    """Videos: fotograma (jpg) para las miniaturas."""
    posterUrl: String
    """Video que aun se esta convirtiendo (sin url todavia)."""
    processing: Boolean!
    """Nombre e inicial del apellido ("Ana T."); null si el cliente suprimio su cuenta."""
    authorLabel: String
    createdAt: String!
  }

  """Foto enviada por el cliente autenticado (o por la persona del personal en el panel), con su estado."""
  type MyProductPhoto {
    id: ID!
    """Null en las rechazadas antes de que el archivo se conservara (antes se borraba al rechazar)."""
    url: String
    mediaType: ProductMediaType!
    """Videos: fotograma (jpg) para las miniaturas."""
    posterUrl: String
    """Video que aun se esta convirtiendo (sin url todavia)."""
    processing: Boolean!
    menuItemName: String!
    orderCode: String
    status: ProductPhotoStatus!
    rejectReason: String
    """Si el producto tiene ahora como imagen principal la copia de esta foto (borrarla no la cambia)."""
    usedAsMain: Boolean!
    createdAt: String!
  }

  """Foto vista desde la moderacion (gestion)."""
  type StaffProductPhoto {
    id: ID!
    url: String
    mediaType: ProductMediaType!
    """Videos: fotograma (jpg) para las miniaturas."""
    posterUrl: String
    """Video que aun se esta convirtiendo (sin url todavia)."""
    processing: Boolean!
    menuItemId: ID!
    menuItemName: String!
    orderCode: String
    """La subio alguien del personal (no da sellos; sin cliente ni pedido)."""
    fromStaff: Boolean!
    """Quien la envio: el cliente o la persona del personal."""
    customerName: String!
    customerCode: String
    status: ProductPhotoStatus!
    rejectReason: String
    """Si dio el sello de foto aprobada (uno por producto y pedido)."""
    stampAwarded: Boolean!
    """Si es la foto principal del producto ahora mismo: deja de serlo si gestion cambia la imagen
    en Carta o elige otra (gana el ultimo cambio). Un video: si es el de su casilla de la carta."""
    usedAsMain: Boolean!
    reviewedByName: String
    reviewedAt: String
    createdAt: String!
  }

  type StaffProductPhotoPage {
    total: Int!
    items: [StaffProductPhoto!]!
  }

  """Producto del ultimo pedido del cliente que aun no tiene foto real: se le pide en la carta."""
  type PhotoSuggestion {
    orderId: ID!
    menuItemId: ID!
    menuItemName: String!
    """Si en la carta tiene una imagen (generada con IA) o ninguna."""
    hasImage: Boolean!
    """Si al publicarla ganaria un sello (tarjeta sin llenar y sin llegar al tope por foto)."""
    givesStamp: Boolean!
  }

  extend type Query {
    """Cliente: foto que pedirle por su ultimo pedido entregado, si es reciente; null si ninguna."""
    myPhotoSuggestion: PhotoSuggestion
    """Publica: fotos de clientes aprobadas de un producto, las mas recientes primero."""
    productPhotos(menuItemId: ID!, limit: Int): [ProductPhoto!]!
    """Cliente: las fotos que ha enviado, las mas recientes primero."""
    myProductPhotos: [MyProductPhoto!]!
    """Gestion: fotos por estado (pendientes: las mas antiguas primero)."""
    productPhotosForReview(status: ProductPhotoStatus!, limit: Int, offset: Int): StaffProductPhotoPage!
    """Personal: las fotos que ha subido la persona de la sesion, las mas recientes primero."""
    myStaffProductPhotos: [MyProductPhoto!]!
    """Gestion: cuantas fotos esperan moderacion (contador del menu del panel)."""
    pendingProductPhotosCount: Int!
  }

  extend type Mutation {
    """Cliente: retira una foto suya (se borra, este como este)."""
    withdrawProductPhoto(id: ID!): Boolean!
    """Personal: borra una foto suya, este como este (solo el autor puede borrarla)."""
    withdrawStaffProductPhoto(id: ID!): Boolean!
    """
    Gestion: aprueba (approve true) o rechaza una foto. Al aprobar da un sello al cliente (uno por
    producto y pedido; las del personal, no); con setAsMain, ademas la pone como foto principal del producto (un
    video: en movimiento en su casilla de la carta, con un maximo de productos). Al
    rechazar (reason opcional) deja de publicarse, pero el archivo se conserva: solo quien la envio
    puede borrarla. Una aprobada se puede rechazar despues para retirarla de la carta.
    """
    moderateProductPhoto(id: ID!, approve: Boolean!, reason: String, setAsMain: Boolean): StaffProductPhoto!
    """Gestion: quita un video de la casilla de la carta (sigue aprobado, en la ficha del producto)."""
    removeTileVideo(id: ID!): Boolean!
  }
`;
