export const pricingTypeDefs = /* GraphQL */ `
  """Precio de un producto en una tarifa."""
  type PriceListItem {
    menuItemId: ID!
    name: String!
    priceCents: Int!
    """Precio que tenia al programar la subida."""
    previousCents: Int
  }

  """Suplemento de una opcion de personalizacion en una tarifa."""
  type PriceListOption {
    groupId: ID!
    optionId: ID!
    """"Leche: Avena"."""
    name: String!
    priceDeltaCents: Int!
    previousCents: Int
  }

  """Tarifa: foto con nombre de los precios de la carta ("Precios 2026")."""
  type PriceList {
    id: ID!
    name: String!
    """PROGRAMADA | APLICADA | CANCELADA"""
    status: String!
    effectiveAt: String!
    appliedAt: String
    createdAt: String!
    createdByName: String
    """La que esta en vigor (la ultima aplicada)."""
    current: Boolean!
    items: [PriceListItem!]!
    options: [PriceListOption!]!
  }

  """Un cambio de precio de un producto o del suplemento de una opcion."""
  type PriceChange {
    id: ID!
    menuItemId: ID
    optionId: ID
    name: String!
    """Null: producto u opcion nuevos."""
    fromCents: Int
    toCents: Int!
    at: String!
    staffName: String
    """carta (editado a mano) | tarifa (subida aplicada)"""
    source: String!
    priceListName: String
  }

  type PricePreviewItem {
    menuItemId: ID!
    name: String!
    categoryName: String
    currentCents: Int!
    newCents: Int!
  }

  type PricePreviewOption {
    groupId: ID!
    optionId: ID!
    name: String!
    currentCents: Int!
    newCents: Int!
  }

  type PricePreview {
    items: [PricePreviewItem!]!
    options: [PricePreviewOption!]!
  }

  input PriceIncreaseInput {
    """Sin enviar: toda la carta."""
    categoryIds: [ID!]
    """Subida en % (p. ej. 8 o 7.5)."""
    percent: Float!
    """Redondeo hacia arriba: 1, 100, 500 o 1000 pesos."""
    roundTo: Int!
    """Subir tambien los suplementos (los que no son 0)."""
    includeOptions: Boolean!
  }

  input PriceListItemInput {
    menuItemId: ID!
    priceCents: Int!
  }

  input PriceListOptionInput {
    optionId: ID!
    priceDeltaCents: Int!
  }

  input PriceListInput {
    name: String!
    """Fecha y hora en que entra en vigor (ISO). Ahora o antes: se aplica ya."""
    effectiveAt: String!
    """Aplicarla ya, con la hora del servidor (no mira effectiveAt)."""
    applyNow: Boolean
    items: [PriceListItemInput!]!
    options: [PriceListOptionInput!]!
  }

  """Precio de una fila del borrador: id es el producto o la opcion."""
  type PriceDraftRow {
    id: ID!
    """Precio que tenia al guardar el borrador."""
    currentCents: Int!
    newCents: Int!
  }

  """Borrador de la propuesta de subida (hay uno como mucho)."""
  type PriceDraft {
    """Null: toda la carta."""
    categoryIds: [ID!]
    percent: Float!
    roundTo: Int!
    includeOptions: Boolean!
    name: String!
    """"2027-01-01T00:00", hora local del formulario."""
    effectiveAt: String!
    """Si es una vuelta a los precios de una tarifa anterior."""
    revertPriceListId: ID
    revertPriceListName: String
    items: [PriceDraftRow!]!
    options: [PriceDraftRow!]!
    updatedAt: String!
    updatedByName: String
  }

  input PriceDraftRowInput {
    id: ID!
    currentCents: Int!
    newCents: Int!
  }

  input PriceDraftInput {
    categoryIds: [ID!]
    percent: Float!
    roundTo: Int!
    includeOptions: Boolean!
    name: String!
    effectiveAt: String!
    revertPriceListId: ID
    items: [PriceDraftRowInput!]!
    options: [PriceDraftRowInput!]!
  }

  """Oferta por franja horaria: rebaja el precio base de unos productos unos dias a unas horas."""
  type Offer {
    id: ID!
    name: String!
    active: Boolean!
    """TARIFA (precios de una tarifa guardada) | PORCENTAJE | PRECIO_FIJO"""
    kind: String!
    priceListId: ID
    priceListName: String
    percent: Float
    fixedCents: Int
    """TODO | CATEGORIAS | PRODUCTOS"""
    scope: String!
    categoryIds: [ID!]!
    menuItemIds: [ID!]!
    """1 = lunes ... 7 = domingo"""
    weekdays: [Int!]!
    """"08:00": hora de la tienda."""
    from: String!
    """"11:00" (sin incluir)."""
    to: String!
    """"2027-01-01", incluido."""
    startDate: String
    endDate: String
    """En marcha ahora mismo."""
    runningNow: Boolean!
  }

  input OfferInput {
    name: String!
    active: Boolean!
    kind: String!
    priceListId: ID
    percent: Float
    fixedCents: Int
    scope: String!
    categoryIds: [ID!]
    menuItemIds: [ID!]
    weekdays: [Int!]!
    from: String!
    to: String!
    startDate: String
    endDate: String
  }

  """Oferta anunciada en la carta del cliente: en marcha o con proximo inicio en los proximos 7 dias."""
  type MenuOffer {
    name: String!
    runningNow: Boolean!
    """En marcha: cuando acaba hoy."""
    endsAt: String
    """Sin empezar: cuando empieza la proxima vez."""
    nextStartAt: String
    """1 = lunes ... 7 = domingo"""
    weekdays: [Int!]!
    from: String!
    to: String!
    startDate: String
    endDate: String
  }

  """Un producto en el informe de ingenieria de carta."""
  type MenuEngineeringItem {
    menuItemId: ID!
    name: String!
    featured: Boolean!
    """A la vista en la carta (ni oculto ni solo en combos)."""
    available: Boolean!
    """Unidades vendidas en el periodo (pedidos entregados)."""
    units: Int!
    """Parte de las ventas de su categoria, en %."""
    sharePct: Float!
    popular: Boolean!
    """Precio medio cobrado (suplementos y ofertas incluidos); sin ventas, el de la carta."""
    avgPriceCents: Int!
    """Coste de materia prima (null si no es fiable: ver costIssue)."""
    costCents: Int
    """Por que no hay coste: SIN_RECETA o FALTAN_PRECIOS (insumos de la receta sin precio). Null: hay coste."""
    costIssue: String
    """Con FALTAN_PRECIOS: los insumos sin precio."""
    missingSupplies: [String!]!
    """Margen de contribucion por unidad: precio medio - coste."""
    marginCents: Int
    marginPct: Float
    totalMarginCents: Int
    """ESTRELLA | CABALLO | ROMPECABEZAS | PERRO | SIN_COSTE"""
    class: String!
  }

  type MenuEngineeringCategory {
    categoryId: ID!
    categoryName: String!
    totalUnits: Int!
    """Unidades a partir de las que un producto es popular (70 % de la media de la categoria)."""
    popularityThreshold: Float!
    """Margen por unidad a partir del que es alto (media de la categoria, ponderada por ventas)."""
    marginThresholdCents: Int
    items: [MenuEngineeringItem!]!
  }

  type MenuEngineering {
    days: Int!
    categories: [MenuEngineeringCategory!]!
  }

  """Una tarifa en la simulacion de ingresos."""
  type PriceSimulationList {
    priceListId: ID!
    name: String!
    """APLICADA | PROGRAMADA | BORRADOR (el de «Subida») | SIMULADA (la subida del % pedido). Las dos ultimas no son tarifas: su id es "borrador" o "simulada"."""
    status: String!
    """Null en BORRADOR y SIMULADA."""
    effectiveAt: String
    current: Boolean!
    """Lo vendido en el periodo a los precios de esta tarifa (sin ofertas)."""
    totalCents: Float!
  }

  type PriceSimulationCategory {
    categoryId: ID!
    categoryName: String!
    units: Int!
    chargedCents: Float!
    """En el orden de PriceSimulation.priceLists."""
    totals: [Float!]!
  }

  """Que se habria ingresado si lo vendido se hubiera cobrado con los precios de cada tarifa."""
  type PriceSimulation {
    """0: desde el principio."""
    days: Int!
    """Pedidos entregados del periodo."""
    orders: Int!
    units: Int!
    """Lo cobrado por los productos (ofertas incluidas; sin empaque, canjes ni descuentos del pedido)."""
    chargedCents: Float!
    """Lo que rebajaron las ofertas por franja (precio sin oferta - cobrado)."""
    offerDiscountCents: Float!
    """Dias (hora de la tienda) con algun pedido entregado."""
    salesDays: Int!
    """Primer y ultimo pedido entregado del periodo (null: ninguno)."""
    firstSaleAt: String
    lastSaleAt: String
    """Unidades de productos que ya no estan en la carta: cuentan al precio cobrado si la tarifa no los tiene."""
    unpricedUnits: Int!
    priceLists: [PriceSimulationList!]!
    categories: [PriceSimulationCategory!]!
  }

  extend type MenuItem {
    """Precio base con la oferta en marcha (null: sin oferta). Los suplementos no cambian."""
    offerPriceCents: Int
    offerName: String
    """Cuando acaba la oferta de hoy."""
    offerEndsAt: String
  }

  extend type Query {
    """Proximo instante en que empieza o acaba una oferta: la carta vuelve a pedir los precios entonces."""
    menuPricesChangeAt: String
    """Ofertas activas para anunciar en la carta: en marcha o que empiezan en los proximos 7 dias."""
    menuOffers: [MenuOffer!]!
    """Gestion: ofertas por franja."""
    offers: [Offer!]!
    """Gestion: tarifas, de la mas reciente a la mas antigua."""
    priceLists: [PriceList!]!
    """Gestion: el borrador de la propuesta de subida, si hay."""
    priceDraft: PriceDraft
    """Gestion: como quedaria la carta con una subida (no guarda nada)."""
    pricePreview(input: PriceIncreaseInput!): PricePreview!
    """
    Gestion: propuesta para volver a los precios de una tarifa ya aplicada (no guarda nada). Los
    productos y suplementos que no estaban en esa tarifa se quedan con su precio actual.
    """
    priceRevertPreview(priceListId: ID!): PricePreview!
    """Gestion: ingenieria de carta de los ultimos 7, 30, 90 o 365 dias."""
    menuEngineering(days: Int!): MenuEngineering!
    """Gestion: lo vendido en los ultimos 7, 30, 90 o 365 dias (0: desde el principio) a los precios de cada tarifa."""
    priceSimulation(
      days: Int!
      """Ademas, una subida hipotetica de este % sobre la carta actual (productos y suplementos)."""
      percent: Float
      """Redondeo hacia arriba de esa subida: 1, 100, 500 (por defecto) o 1000 pesos."""
      roundTo: Int
    ): PriceSimulation!
    """Gestion: cambios de precio de un producto, de una opcion, o los ultimos de todos."""
    priceHistory(menuItemId: ID, optionId: ID, limit: Int): [PriceChange!]!
  }

  extend type Mutation {
    """Gestion: guarda una tarifa nueva que entra en vigor en su fecha."""
    savePriceList(input: PriceListInput!): PriceList!
    """Gestion: guarda (o sustituye) el borrador de la propuesta de subida."""
    savePriceDraft(input: PriceDraftInput!): PriceDraft!
    """Gestion: descarta el borrador de la propuesta de subida."""
    deletePriceDraft: Boolean!
    """Gestion: cancela una tarifa programada que aun no se ha aplicado."""
    cancelPriceList(id: ID!): PriceList!
    """Gestion: crea (sin id) o cambia una oferta."""
    saveOffer(id: ID, input: OfferInput!): Offer!
    deleteOffer(id: ID!): Boolean!
  }
`;
