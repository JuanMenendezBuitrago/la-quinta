export const payrollTypeDefs = /* GraphQL */ `
  """Habilidad de la lista del plus de habilidades."""
  type PaySkill {
    id: ID!
    name: String!
  }

  """Pluses del sueldo (solo gestion). Importes en pesos. Un tope null = sin tope."""
  type PayrollSettings {
    """Habilidades: el plus se gana solo con todas marcadas."""
    skills: [PaySkill!]!
    """Plus de habilidades (importe unico: es su propio tope)."""
    skillsBonusCents: Int!
    """Plus de antiguedad: lo que suma cada mes cumplido desde la fecha de ingreso."""
    seniorityBonusPerMonthCents: Int!
    seniorityBonusCapCents: Int
    """Objetivo: ventas cobradas de un periodo de caja (de un cierre al siguiente)."""
    dailyGoalCents: Int!
    """Plus de objetivos: lo que suma cada periodo de caja que llega al objetivo y en el que tuvo turno."""
    goalBonusPerPeriodCents: Int!
    goalBonusCapCents: Int
    """Bonus por cada foto o video de un producto que sube alguien del personal y gestion aprueba."""
    mediaBonusPerItemCents: Int!
    mediaBonusCapCents: Int
  }

  """Habilidad al guardar la lista: con id, la que ya existia (se conserva quien la tiene); sin id, nueva."""
  input PaySkillInput {
    id: ID
    name: String!
  }

  input PayrollSettingsInput {
    skills: [PaySkillInput!]
    skillsBonusCents: Int
    seniorityBonusPerMonthCents: Int
    """null = sin tope (los demas campos: null se ignora)."""
    seniorityBonusCapCents: Int
    dailyGoalCents: Int
    goalBonusPerPeriodCents: Int
    """null = sin tope."""
    goalBonusCapCents: Int
    mediaBonusPerItemCents: Int
    """null = sin tope."""
    mediaBonusCapCents: Int
  }

  type StaffSkillsBonus {
    """Habilidades de la lista y cuantas tiene marcadas."""
    total: Int!
    have: Int!
    """Las que le faltan."""
    missing: [String!]!
    earned: Boolean!
    amountCents: Int!
  }

  type StaffSeniorityBonus {
    """YYYY-MM-DD: la de ingreso o, sin ella, la de alta de la cuenta (hireDateSet false)."""
    hireDate: String!
    hireDateSet: Boolean!
    """Meses cumplidos al final del mes (o a hoy, en el mes en curso)."""
    months: Int!
    amountCents: Int!
    """Llego al tope."""
    capped: Boolean!
  }

  """Periodo de caja cerrado en el mes."""
  type StaffGoalPeriod {
    periodStart: String!
    periodEnd: String!
    salesCents: Int!
    reached: Boolean!
    """Tuvo un turno dentro del periodo."""
    worked: Boolean!
  }

  type StaffGoalBonus {
    goalCents: Int!
    """Periodos que llegaron al objetivo y en los que tuvo turno."""
    periodsEarned: Int!
    periods: [StaffGoalPeriod!]!
    amountCents: Int!
    capped: Boolean!
  }

  """Fotos y videos del personal aprobados en el mes (aunque despues se retiraran de la carta)."""
  type StaffMediaBonus {
    photos: Int!
    videos: Int!
    amountCents: Int!
    capped: Boolean!
  }

  """Pluses de un mes. Con la configuracion vigente, tambien para meses pasados."""
  type StaffBonuses {
    month: String!
    """Tuvo algun turno ya hecho en el mes: sin turnos no se gana el plus de objetivos (los demas, si)."""
    worked: Boolean!
    """Trabajaba aqui ese mes: no es un mes entero antes de su ingreso ni despues de desactivar la
    cuenta. Si no, no gana habilidades ni antiguedad."""
    employed: Boolean!
    skills: StaffSkillsBonus!
    seniority: StaffSeniorityBonus!
    goal: StaffGoalBonus!
    """No depende de los turnos."""
    media: StaffMediaBonus!
    totalCents: Int!
  }

  """Lo que se le debe a una persona desde el dia siguiente a su ultima paga hasta ahora."""
  type StaffPayDue {
    """YYYY-MM-DD, incluido en lo ya pagado."""
    lastPaidDate: String!
    workedMinutes: Int!
    """Horas de sus turnos ya hechos, con las extra (null: sin tarifa por hora)."""
    hoursCents: Int
    """Pluses ganados desde entonces."""
    bonusesCents: Int!
  }

  enum StaffPayProblem {
    """Sin fecha de ultima paga: no se sabe desde cuando se le debe."""
    SIN_FECHA
    FECHA_ANTIGUA
    """Tiene horas pero no tarifa: solo se suman los pluses."""
    SIN_TARIFA
  }

  """Lo que se le debe a una persona activa, para el resumen de gestion."""
  type StaffPayOverview {
    staffId: ID!
    name: String!
    avatar: String
    """null: las horas son las del mes en curso."""
    lastPaidDate: String
    workedMinutes: Int!
    bonusesCents: Int!
    """Horas y pluses (null si no se puede calcular)."""
    owedCents: Int
    problem: StaffPayProblem
  }

  extend type StaffPay {
    """YYYY-MM-DD: fecha de ingreso para la antiguedad (null: se usa la de alta de la cuenta)."""
    hireDate: String
    """Habilidades marcadas (ids de PayrollSettings.skills que siguen en la lista)."""
    skillIds: [ID!]!
  }

  extend type Query {
    """Gestion (con su propia cuenta): configuracion de los pluses."""
    payrollSettings: PayrollSettings!
    """Gestion (con su propia cuenta): pluses de una persona en un mes (YYYY-MM, hora de la tienda)."""
    staffBonuses(staffId: ID!, month: String!): StaffBonuses!
    """Gestion (con su propia cuenta): lo que se le debe a una persona (null: sin fecha de ultima paga)."""
    staffPayDue(staffId: ID!): StaffPayDue
    """Gestion (con su propia cuenta): horas y sueldo que se debe a cada persona activa."""
    staffPayOverview: [StaffPayOverview!]!
  }

  extend type Mutation {
    """Gestion (con su propia cuenta). Solo cambia los campos presentes."""
    updatePayrollSettings(input: PayrollSettingsInput!): PayrollSettings!
    """Gestion (con su propia cuenta): habilidades de una persona y su fecha de ingreso (hireDate
    null la quita; sin el argumento no se toca)."""
    setStaffBonusData(id: ID!, skillIds: [ID!], hireDate: String): Staff!
  }
`;
