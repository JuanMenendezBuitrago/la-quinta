export const loyaltyTypeDefs = /* GraphQL */ `
  type LoyaltyTransaction {
    id: ID!
    stamps: Int!
    reason: String!
    createdAt: String!
  }

  """Un sello de la tarjeta y lo que lo justifico."""
  type CardStamp {
    """pedido (productName: el producto que lo dio, si el modo es por producto), foto (productName:
    el de la foto publicada en la carta) o ajuste del personal (note: el motivo)."""
    source: String!
    productName: String
    orderCode: String
    note: String
    earnedAt: String!
  }

  type LoyaltyStatus {
    balance: Int!
    rewardThreshold: Int!
    rewardAvailable: Boolean!
    history: [LoyaltyTransaction!]!
    """Los sellos que tiene, del mas antiguo al mas nuevo (los primeros rewardThreshold son la tarjeta)."""
    cardStamps: [CardStamp!]!
  }

  extend type CustomerDetail {
    """Los sellos que tiene, del mas antiguo al mas nuevo, con lo que justifico cada uno."""
    cardStamps: [CardStamp!]!
  }

  extend type Customer {
    """Si tiene sellos para canjear la recompensa (p. ej. como descuento "Canje de sellos" del pedido)."""
    rewardAvailable: Boolean!
    """Sellos que tiene ahora (para el ticket impreso)."""
    stampsBalance: Int!
  }

  extend type CustomerMatch {
    rewardAvailable: Boolean!
  }

  """Codigo de canje temporal (6 cifras) que el cliente enseña en el local para canjear la recompensa."""
  type RedeemCode {
    code: String!
    expiresAt: String!
  }

  extend type Query {
    """Saldo de sellos e historial del cliente autenticado."""
    myLoyaltyStatus: LoyaltyStatus!
  }

  extend type Mutation {
    """Cliente con la tarjeta llena: genera un codigo de canje temporal (sustituye al anterior)."""
    requestRedeemCode: RedeemCode!
    """Personal: comprueba el codigo de canje del cliente antes de aplicar el canje (los fallos cuentan)."""
    checkRedeemCode(customerId: ID!, code: String!): Boolean!
    """Personal (barra y gestion): suma (positivo) o resta (negativo) sellos a un cliente. El motivo es obligatorio."""
    adjustCustomerStamps(customerId: ID!, stamps: Int!, note: String!): LoyaltyStatus!
  }
`;
