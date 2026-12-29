export const inventoryTypeDefs = /* GraphQL */ `
  """Unidad base del insumo: gramos, mililitros o unidades (vasos, tapas...)."""
  enum SupplyUnit {
    g
    ml
    ud
  }

  enum StockReason {
    compra
    consumo
    merma
    conteo
    ajuste
    produccion
  }

  """Materia prima o insumo del almacen."""
  type Supply {
    id: ID!
    name: String!
    unit: SupplyUnit!
    category: String!
    minStock: Float!
    """Stock teorico: entradas menos consumos, corregido con cada conteo."""
    stock: Float!
    """Stock igual o por debajo del minimo."""
    low: Boolean!
    active: Boolean!
    """Solo Gestion: precio de referencia, lo que cuesta un paquete (COP)."""
    packPriceCents: Int
    """Solo Gestion: lo que trae ese paquete, en la unidad base."""
    packQty: Float
    """
    Solo Gestion: coste por unidad base (COP por g, ml o ud). En una elaboracion, el de sus
    ingredientes por tanda / lo que sale (o su propio precio si a algun ingrediente le falta).
    """
    unitCostCents: Float
    priceUpdatedAt: String
    """Solo Gestion: precio del proveedor habitual, del que sale el de referencia. Null: puesto a mano."""
    supplierPriceId: ID
  }

  """Coste de materia prima de un producto de la carta, con su receta y los precios de referencia."""
  type ProductCost {
    menuItemId: ID!
    name: String!
    categoryId: ID!
    categoryName: String!
    priceCents: Int!
    available: Boolean!
    onlyInCombos: Boolean!
    isCombo: Boolean!
    """Sin receta (o, en un combo, sin partes con receta) no hay coste."""
    hasRecipe: Boolean!
    """
    Coste para tomar aqui, con lo que peor deja el margen: en cada personalizacion, la opcion que mas
    sube el coste (menos el suplemento que cobra) y, en un combo, la parte a elegir mas cara.
    """
    costCents: Float
    """Con las opciones y partes mas baratas de hacer (coste real, sin descontar suplementos)."""
    costMinCents: Float
    """Solo la receta, sin personalizaciones (null en los combos)."""
    recipeCents: Float
    """Lo que suman las lineas solo para llevar (vasos, tapas...)."""
    takeawayExtraCents: Float!
    """Combo: lo que costarian sus partes pedidas por separado (con la opcion mas cara)."""
    separatePriceCents: Int
    """Insumos sin precio (o recetas que faltan): el coste se queda corto hasta ponerlos."""
    missing: [String!]!
  }

  type StockMovement {
    id: ID!
    delta: Float!
    reason: StockReason!
    """Consumo: codigo del pedido entregado."""
    orderCode: String
    """Quien lo registro (vacio en el consumo automatico)."""
    staffName: String
    note: String
    countedQty: Float
    createdAt: String!
  }

  type RecipeLine {
    supply: Supply!
    qty: Float!
    onlyTakeaway: Boolean!
  }

  """Un paso de la preparacion, con su foto opcional."""
  type RecipeStep {
    text: String!
    """Ruta de la foto (/uploads/...)."""
    imageUrl: String
  }

  input RecipeStepInput {
    text: String!
    """Ruta devuelta por POST /uploads."""
    imageUrl: String
  }

  type Recipe {
    menuItemId: ID!
    lines: [RecipeLine!]!
    """Como se prepara una unidad, en orden."""
    steps: [RecipeStep!]!
    """Tiempo estimado de preparacion de una unidad, en minutos."""
    estimatedMinutes: Float
  }

  type PreparationLine {
    supply: Supply!
    """Por tanda, en la unidad base del ingrediente."""
    qty: Float!
  }

  """Elaboracion: insumo que se prepara en casa (guacamole...) con otros insumos."""
  type Preparation {
    supply: Supply!
    """Lo que sale de una tanda, en la unidad base del insumo producido."""
    yieldQty: Float!
    lines: [PreparationLine!]!
    """Como se prepara una tanda, en orden."""
    steps: [RecipeStep!]!
    """Tiempo estimado de una tanda, en minutos."""
    estimatedMinutes: Float
  }

  """Insumo que es una opcion de la carta (p. ej. Leche "Avena" = "Leche de avena")."""
  type OptionSupply {
    optionId: ID!
    supply: Supply!
    """Cantidad por unidad cuando la opcion se anade (no sustituye a un insumo de la receta)."""
    qty: Float
  }

  type SupplyAlert {
    supplyId: ID!
    name: String!
    stock: Float!
    minStock: Float!
    unit: SupplyUnit!
  }

  input SupplyInput {
    name: String!
    unit: SupplyUnit!
    category: String
    minStock: Float!
    """
    Precio de referencia: los dos o ninguno. Sin mandarlos, no se tocan; a null, se quitan. Con
    proveedor habitual no se puede cambiar aqui: sale de su precio.
    """
    packPriceCents: Int
    packQty: Float
  }

  input StockCountInput {
    supplyId: ID!
    countedQty: Float!
  }

  input RecipeLineInput {
    supplyId: ID!
    qty: Float!
    onlyTakeaway: Boolean!
  }

  input PreparationLineInput {
    supplyId: ID!
    qty: Float!
  }

  extend type Query {
    """Barra y Gestion. Los inactivos solo si se piden."""
    supplies(includeInactive: Boolean): [Supply!]!
    """Historial de un insumo, del mas reciente al mas antiguo."""
    supplyMovements(supplyId: ID!, limit: Int, offset: Int): [StockMovement!]!
    """Barra y Gestion: recetas de todos los productos que tienen una (el Recetario las muestra a la barra)."""
    recipes: [Recipe!]!
    """Barra y Gestion: elaboraciones (para producirlas) con su receta por tanda."""
    preparations: [Preparation!]!
    """Gestion: que insumo es cada opcion de la carta (solo las que tienen uno asignado)."""
    optionSupplies: [OptionSupply!]!
    """Gestion: coste de materia prima de cada producto de la carta."""
    productCosts: [ProductCost!]!
  }

  extend type Mutation {
    """Gestion. initialStock crea un conteo inicial."""
    createSupply(input: SupplyInput!, initialStock: Float): Supply!
    updateSupply(id: ID!, input: SupplyInput!): Supply!
    setSupplyActive(id: ID!, active: Boolean!): Supply!
    """Solo si no tiene movimientos ni esta en ninguna receta (para errores al crearlo)."""
    deleteSupply(id: ID!): Boolean!
    """Personal (barra y gestion): correccion manual del saldo, con motivo."""
    adjustStock(supplyId: ID!, delta: Float!, note: String!): Supply!
    """
    Gestion: sin ingredientes ni pasos ni tiempo, borra la receta. steps y estimatedMinutes sin
    enviar se quedan como estaban; estimatedMinutes null lo quita.
    """
    setRecipe(menuItemId: ID!, lines: [RecipeLineInput!]!, steps: [RecipeStepInput!], estimatedMinutes: Float): Recipe
    """
    Gestion: receta de una tanda de una elaboracion. lines vacio la deja de ser. steps y
    estimatedMinutes, como en setRecipe.
    """
    setPreparation(supplyId: ID!, yieldQty: Float!, lines: [PreparationLineInput!]!, steps: [RecipeStepInput!], estimatedMinutes: Float): Preparation
    """
    Gestion: el insumo que es una opcion de la carta. Al pedirla en lugar de la de por defecto,
    la receta cambia un insumo por otro en la misma cantidad; si no hay nada que cambiar, se
    anade qty de este insumo. supplyId null quita la relacion.
    """
    setOptionSupply(optionId: ID!, supplyId: ID, qty: Float): OptionSupply

    """Barra y Gestion: entrada de mercancia."""
    recordStockEntry(supplyId: ID!, qty: Float!, note: String): Supply!
    """Barra y Gestion: producto tirado, roto, caducado..."""
    recordWaste(supplyId: ID!, qty: Float!, note: String!): Supply!
    """
    Barra y Gestion: se ha preparado qty (unidad base) de una elaboracion. Resta sus ingredientes
    en proporcion a la tanda y suma lo producido. Devuelve todos los insumos afectados.
    """
    recordProduction(supplyId: ID!, qty: Float!, note: String): [Supply!]!
    """Barra y Gestion: conteo fisico de uno o varios insumos."""
    recordStockCount(counts: [StockCountInput!]!, note: String): [Supply!]!
  }

  extend type Subscription {
    """Personal: un insumo acaba de bajar a su minimo."""
    inventoryAlerts: SupplyAlert!
  }
`;
