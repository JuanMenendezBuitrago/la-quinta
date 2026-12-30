export const suppliersTypeDefs = /* GraphQL */ `
  """Que vende un proveedor."""
  enum SupplierKind {
    PRODUCTOS
    SERVICIOS
    AMBOS
  }

  """Proveedor del local (solo gestion). Importes en pesos."""
  type Supplier {
    id: ID!
    name: String!
    kind: SupplierKind!
    contactName: String
    phone: String
    email: String
    notes: String
    prices: [SupplierPrice!]!
    files: [SupplierFile!]!
    createdAt: String!
    updatedAt: String!
  }

  type SupplierPrice {
    id: ID!
    product: String!
    """Formato de venta: "bolsa 1 kg", "caja x 12"..."""
    presentation: String
    priceCents: Int!
    notes: String
    """Precio anterior, si se cambio."""
    previousPriceCents: Int
    priceUpdatedAt: String!
    """Insumo del inventario que es este producto (null: sin enlazar)."""
    supplyId: ID
    """Lo que trae, en la unidad base del insumo."""
    packQty: Float
    """Es el precio habitual de su insumo: fija el coste de las recetas."""
    main: Boolean!
  }

  """Un precio de proveedor enlazado a un insumo."""
  type SupplyOffer {
    supplierId: ID!
    supplierName: String!
    price: SupplierPrice!
  }

  """Archivo del proveedor (lista de precios, catalogo...). Se descarga por
  GET /uploads/supplier-file/<supplierId>/<id> con sesion de gestion."""
  type SupplierFile {
    id: ID!
    fileName: String!
    mimeType: String!
    size: Int!
    uploadedAt: String!
    uploadedByName: String
  }

  input SupplierInput {
    name: String!
    """Sin el: PRODUCTOS al crear; al editar, el que tenia."""
    kind: SupplierKind
    contactName: String
    phone: String
    email: String
    notes: String
  }

  input SupplierPriceInput {
    product: String!
    presentation: String
    priceCents: Int!
    notes: String
  }

  extend type Query {
    """Gestion: proveedores con sus precios y archivos, por nombre."""
    suppliers: [Supplier!]!
    """Gestion: quien vende un insumo, del mas barato al mas caro por unidad."""
    supplyOffers(supplyId: ID!): [SupplyOffer!]!
  }

  extend type Mutation {
    createSupplier(input: SupplierInput!): Supplier!
    updateSupplier(id: ID!, input: SupplierInput!): Supplier!
    """Borra el proveedor con sus precios y sus archivos."""
    deleteSupplier(id: ID!): Boolean!
    addSupplierPrice(supplierId: ID!, input: SupplierPriceInput!): Supplier!
    """Si cambia el precio, el anterior queda en previousPriceCents."""
    updateSupplierPrice(supplierId: ID!, priceId: ID!, input: SupplierPriceInput!): Supplier!
    """
    Dice que insumo es este producto y cuanto trae. Con main, pasa a ser su precio habitual y fija
    su coste (tambien cuando cambie). Quitarle main deja en el insumo el ultimo precio.
    """
    linkSupplierPrice(supplierId: ID!, priceId: ID!, supplyId: ID!, packQty: Float!, main: Boolean!): Supplier!
    unlinkSupplierPrice(supplierId: ID!, priceId: ID!): Supplier!
    deleteSupplierPrice(supplierId: ID!, priceId: ID!): Supplier!
    """Los archivos se suben por POST /uploads/supplier-file?supplierId=<id>."""
    deleteSupplierFile(supplierId: ID!, fileId: ID!): Supplier!
  }
`;
