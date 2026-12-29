export const costsTypeDefs = /* GraphQL */ `
  enum CostChangeKind {
    """El proveedor cambio lo que cobra."""
    precio
    """El insumo paso a costearse con otro proveedor, o se corrigio lo que trae."""
    habitual
    """Precio de referencia cambiado a mano en Inventario."""
    manual
  }

  """Un cambio de precio de un proveedor o del coste de un insumo (solo gestion). Importes en pesos."""
  type CostChange {
    id: ID!
    kind: CostChangeKind!
    at: String!
    """Cambio el coste del insumo, y con el el de sus recetas."""
    affectsCost: Boolean!
    supplyId: ID
    supplyName: String
    unit: SupplyUnit
    supplierId: ID
    supplierName: String
    priceId: ID
    product: String
    fromCents: Int!
    toCents: Int!
    """Coste por unidad base del insumo; null si el precio no estaba enlazado."""
    fromUnitCents: Float
    toUnitCents: Float
  }

  """Insumo que cuesta mas que la ultima vez que gestion lo reviso."""
  type CostAlert {
    supplyId: ID!
    supplyName: String!
    unit: SupplyUnit!
    fromUnitCents: Float!
    toUnitCents: Float!
    """Fecha del ultimo cambio."""
    at: String!
    """Los cambios que resume, para darlos por revisados."""
    changeIds: [ID!]!
    """Productos a los que les sube el coste, del que peor margen queda al mejor."""
    products: [CostAlertProduct!]!
  }

  type CostAlertProduct {
    menuItemId: ID!
    name: String!
    priceCents: Int!
    """Con que opcion sube, si no es en la forma normal de pedirlo."""
    option: String
    """Coste menos los suplementos que cobra."""
    fromCents: Float!
    toCents: Float!
    """A algun otro insumo le falta el precio: el margen real es menor."""
    incomplete: Boolean!
  }

  extend type Query {
    """Gestion: subidas de coste sin revisar y los productos a los que afectan."""
    costAlerts: [CostAlert!]!
    costAlertsCount: Int!
    """Gestion: ultimos cambios, los mas recientes primero."""
    costChanges: [CostChange!]!
  }

  extend type Mutation {
    """Da por revisados esos cambios. Devuelve cuantas subidas quedan."""
    reviewCostChanges(ids: [ID!]!): Int!
  }
`;
