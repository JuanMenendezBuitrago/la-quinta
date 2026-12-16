export const suppliersTypeDefs = /* GraphQL */ `
  """Proveedor del local (solo gestion). Importes en pesos."""
  type Supplier {
    id: ID!
    name: String!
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
  }

  extend type Mutation {
    createSupplier(input: SupplierInput!): Supplier!
    updateSupplier(id: ID!, input: SupplierInput!): Supplier!
    """Borra el proveedor con sus precios y sus archivos."""
    deleteSupplier(id: ID!): Boolean!
    addSupplierPrice(supplierId: ID!, input: SupplierPriceInput!): Supplier!
    """Si cambia el precio, el anterior queda en previousPriceCents."""
    updateSupplierPrice(supplierId: ID!, priceId: ID!, input: SupplierPriceInput!): Supplier!
    deleteSupplierPrice(supplierId: ID!, priceId: ID!): Supplier!
    """Los archivos se suben por POST /uploads/supplier-file?supplierId=<id>."""
    deleteSupplierFile(supplierId: ID!, fileId: ID!): Supplier!
  }
`;
