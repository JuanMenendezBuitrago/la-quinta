export const customersTypeDefs = /* GraphQL */ `
  """Cliente con sus cifras, para el panel del personal."""
  type CustomerSummary {
    id: ID!
    name: String!
    email: String
    phone: String
    customerCode: String!
    avatar: String
    """Dia y mes de cumpleaños (sin año); null si no lo ha indicado."""
    birthday: Birthday
    createdAt: String!
    """Pedidos de cualquier estado."""
    ordersCount: Int!
    deliveredCount: Int!
    cancelledCount: Int!
    """Total de los pedidos entregados (pesos)."""
    spentCents: Int!
    lastOrderAt: String
    stampsBalance: Int!
    rewardAvailable: Boolean!
    """Marcada por gestion como cuenta de prueba (se puede borrar entera)."""
    isTest: Boolean!
    """Su correo parece de prueba (p. ej. @example.com o .local): solo una sugerencia."""
    looksLikeTest: Boolean!
  }

  """Lo que se borraria con un cliente de prueba, para enseñarlo antes de confirmar."""
  type CustomerPurgePreview {
    orders: Int!
    """Pedidos sin cerrar: con alguno no se puede borrar."""
    openOrders: Int!
    spentCents: Int!
    stampMovements: Int!
    photos: Int!
    """De ellas, publicadas en la carta."""
    publishedPhotos: Int!
    reviews: Int!
    """Filas suyas ya escritas en la hoja de Google (se quitan)."""
    sheetRows: Int!
  }

  type CustomerPurgeResult {
    orders: Int!
    stampMovements: Int!
    photos: Int!
    reviews: Int!
  }

  type CustomerPage {
    total: Int!
    items: [CustomerSummary!]!
  }

  type CustomerStampMovement {
    id: ID!
    stamps: Int!
    """pedido, canje, ajuste o foto (foto de cliente aprobada)."""
    reason: String!
    note: String
    """Codigo del pedido que dio los sellos, si lo hay."""
    orderCode: String
    """Nombre del miembro del personal que hizo el ajuste o el canje, si lo hay."""
    staffName: String
    """Productos que dieron los sellos (pedido por producto o foto publicada), p. ej. "Latte ×2"."""
    items: [CustomerStampItem!]!
    createdAt: String!
  }

  type CustomerStampItem {
    name: String!
    stamps: Int!
  }

  type CustomerDetail {
    customer: CustomerSummary!
    rewardThreshold: Int!
    """Mas recientes primero."""
    orders: [Order!]!
    """Mas recientes primero."""
    stamps: [CustomerStampMovement!]!
  }

  """Clientes nuevos de un dia y los que habia al acabarlo."""
  type CustomerSignupsDay {
    """YYYY-MM-DD"""
    date: String!
    count: Int!
    total: Int!
  }

  extend type Query {
    """Gestion: altas por dia de los ultimos dias (30 por defecto, hoy incluido), sin cuentas eliminadas ni de prueba."""
    customerSignups(days: Int): [CustomerSignupsDay!]!
    """Personal (barra y gestion): clientes registrados (sin las cuentas eliminadas), mas recientes primero.
    search busca en nombre, email, telefono y codigo de cliente."""
    customers(search: String, limit: Int, offset: Int, testOnly: Boolean): CustomerPage!
    """Personal (barra y gestion): ficha completa de un cliente."""
    customerDetail(id: ID!): CustomerDetail!
    """Gestion: lo que se borraria con un cliente marcado como de prueba."""
    customerPurgePreview(id: ID!): CustomerPurgePreview!
  }

  extend type Mutation {
    """Personal (barra y gestion): pone, cambia o quita (month y day null) el cumpleaños de un cliente.
    El cliente solo puede indicarlo una vez (setMyBirthday); despues lo cambia el personal."""
    setCustomerBirthday(customerId: ID!, month: Int, day: Int): Birthday
    """Gestion: marca o desmarca un cliente como cuenta de prueba."""
    setCustomerTest(customerId: ID!, isTest: Boolean!): Boolean!
    """Gestion: borra un cliente marcado como de prueba con sus pedidos, sellos, fotos, opiniones y filas
    de la hoja. confirmCode: su codigo de cliente, escrito para confirmar."""
    purgeTestCustomer(customerId: ID!, confirmCode: String!): CustomerPurgeResult!
  }
`;
