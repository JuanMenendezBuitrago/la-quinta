export const operatingTypeDefs = /* GraphQL */ `
  enum OperatingCategory {
    ALQUILER
    SERVICIOS
    """Costes del personal aparte del sueldo (seguridad social, dotacion...)."""
    PERSONAL
    IMPUESTOS
    MANTENIMIENTO
    OTROS
  }

  """Cada cuanto se paga."""
  enum OperatingFrequency {
    SEMANA
    QUINCENA
    MES
    BIMESTRE
    TRIMESTRE
    SEMESTRE
    ANUAL
  }

  """Gasto fijo del local. Importes en pesos, como el resto de campos "Cents"."""
  type OperatingCost {
    id: ID!
    name: String!
    category: OperatingCategory!
    """Lo que se paga cada vez."""
    amountCents: Int!
    frequency: OperatingFrequency!
    """Lo que supone al mes."""
    monthlyCents: Int!
  }

  """Sueldo de una persona en el mes: horas de sus turnos (tambien los programados) y pluses."""
  type OperatingWage {
    staffId: ID!
    name: String!
    avatar: String
    minutes: Int!
    hoursCents: Int!
    bonusesCents: Int!
    totalCents: Int!
    """Tiene turnos pero no tarifa por hora: sus horas no estan sumadas."""
    missingRate: Boolean!
  }

  """Lo que cuesta tener abierto el local un mes, sin contar lo que se compra para vender."""
  type OperatingSummary {
    month: String!
    costs: [OperatingCost!]!
    wages: [OperatingWage!]!
    fixedCents: Int!
    wagesCents: Int!
    totalCents: Int!
    """Dias y minutos de apertura del mes, segun el horario del local."""
    openDays: Int!
    openMinutes: Int!
    """null si el local no abre ningun dia."""
    perDayCents: Int
    perHourCents: Int
  }

  input OperatingCostInput {
    name: String!
    category: OperatingCategory!
    amountCents: Int!
    frequency: OperatingFrequency!
  }

  extend type Query {
    """Gestion (con su propia cuenta, porque lleva sueldos): gastos operativos de un mes (YYYY-MM)."""
    operatingSummary(month: String!): OperatingSummary!
  }

  extend type Mutation {
    """Gestion: crea un gasto fijo o, con id, lo cambia."""
    saveOperatingCost(id: ID, input: OperatingCostInput!): Boolean!
    deleteOperatingCost(id: ID!): Boolean!
  }
`;
