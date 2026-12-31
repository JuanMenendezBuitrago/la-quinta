export const menuTypeDefs = /* GraphQL */ `
  type MenuCategory {
    id: ID!
    name: String!
    order: Int!
    """Por defecto solo los disponibles que se venden sueltos. Con includeUnavailable: true (requiere
    personal) trae tambien los ocultos y los que solo van en combos."""
    items(includeUnavailable: Boolean): [MenuItem!]!
  }

  """Casilla de un producto en la carta publica, en columnas x filas: 1x1, 2x1, 1x2 y 2x2."""
  enum TileSize {
    NORMAL
    ANCHO
    ALTO
    GRANDE
  }

  type TileVideo {
    url: String!
    posterUrl: String!
  }

  type MenuItem {
    id: ID!
    category: MenuCategory!
    name: String!
    description: String
    priceCents: Int!
    allergens: [String!]!
    available: Boolean!
    """Solo se vende dentro de un combo: no sale suelto en la carta (ni en items sin includeUnavailable)."""
    onlyInCombos: Boolean!
    """Destacado: el primero de su categoria y con la etiqueta "Recomendado" en la carta."""
    featured: Boolean!
    """Lo que ocupa su casilla en la carta publica."""
    tileSize: TileSize!
    imageUrl: String
    """Si tiene una foto de verdad, y no una de las generadas con IA (o ninguna), que hay que sustituir."""
    hasRealPhoto: Boolean!
    """Mas fotos del producto, ademas de la principal (imageUrl), en orden. Salen en su ficha."""
    extraImageUrls: [String!]!
    """Video en movimiento para su casilla de la carta (corto y sin sonido) y su fotograma. Pocos productos lo tienen."""
    tileVideo: TileVideo
    """Combo de precio cerrado: lleva otros productos de la carta (comboItems)."""
    isCombo: Boolean!
    """Partes del combo: un producto fijo o varios para elegir uno al pedir (la eleccion va como
    personalizacion obligatoria del combo). Vacio en los productos normales."""
    comboItems: [ComboSlot!]!
    """Personalizaciones que admite (p. ej. tipo de leche), en orden de visualizacion."""
    modifiers: [MenuItemModifier!]!
    """«Va bien con»: productos que se sugieren al pedir este, en orden de preferencia. Puede incluir
    productos ocultos o agotados: quien los muestra se salta los que no estan en la carta."""
    pairingIds: [ID!]!
  }

  type ComboSlot {
    """Nombre de la eleccion ("Café"); null en las fijas."""
    label: String
    quantity: Int!
    """Uno: va fijo. Varios: se elige uno al pedir."""
    products: [ComboProduct!]!
  }

  type ComboProduct {
    id: ID!
    name: String!
  }

  input ComboSlotInput {
    label: String
    quantity: Int
    menuItemIds: [ID!]!
  }

  type ModifierOption {
    id: ID!
    name: String!
    """Suplemento sobre el precio del producto (0 = sin recargo)."""
    priceDeltaCents: Int!
    available: Boolean!
  }

  """Personalizacion reutilizable entre productos, p. ej. "Leche": entera, deslactosada, avena."""
  type ModifierGroup {
    id: ID!
    name: String!
    """Minimo y maximo de opciones a elegir: "Leche" es 1 y 1 (una y solo una)."""
    minSelect: Int!
    maxSelect: Int!
    """Eleccion de un combo: la crea y la borra el combo; no se edita como personalizacion."""
    isCombo: Boolean!
    """Por defecto solo las disponibles. Con includeUnavailable: true (requiere personal) trae tambien las agotadas."""
    options(includeUnavailable: Boolean): [ModifierOption!]!
  }

  type MenuItemModifier {
    group: ModifierGroup!
    """Opcion que lleva el producto si no se pide otra (la de su receta)."""
    defaultOptionId: ID
    """Combo: parte(s) de la que viene esta personalizacion ("Cappuccino"); null si es del propio producto."""
    comboPartName: String
    """Combo: solo se pide si esta elegida una de estas opciones (la parte a elegir de la que viene). Vacio: siempre."""
    showIfOptionIds: [ID!]!
  }

  input MenuItemModifierInput {
    groupId: ID!
    defaultOptionId: ID
  }

  input ModifierOptionInput {
    """Id de una opcion existente para conservarla (los pedidos y productos la referencian); vacio = nueva."""
    id: ID
    name: String!
    priceDeltaCents: Int!
    available: Boolean
  }

  input ModifierGroupInput {
    name: String!
    minSelect: Int!
    maxSelect: Int!
    options: [ModifierOptionInput!]!
  }

  input MenuItemInput {
    categoryId: ID!
    name: String!
    description: String
    priceCents: Int!
    allergens: [String!]
    available: Boolean
    """Solo dentro de combos. Un combo no puede serlo."""
    onlyInCombos: Boolean
    """Si se omite, no cambia."""
    tileSize: TileSize
    imageUrl: String
    """Mas fotos, ademas de la principal (como mucho 8). Si se omite, no cambian."""
    extraImageUrls: [String!]
    """Si se omite, el producto conserva las personalizaciones que tenia."""
    modifiers: [MenuItemModifierInput!]
    """Partes del combo. Si se omite, no cambian; lista vacia: deja de ser combo."""
    comboItems: [ComboSlotInput!]
    """«Va bien con» (como mucho 4). Si se omite, no cambian."""
    pairingIds: [ID!]
  }

  extend type Query {
    """Carta completa, agrupada por categoria y en orden de visualizacion."""
    menu: [MenuCategory!]!
    """Ultimo cambio en un producto de la carta (ISO): fecha de la portada en el sitemap. Null: carta vacia."""
    menuUpdatedAt: String
    """Personalizaciones disponibles para asignar a productos (panel de gestion)."""
    modifierGroups: [ModifierGroup!]!
  }

  extend type Mutation {
    createMenuCategory(name: String!, order: Int): MenuCategory!
    updateMenuCategory(id: ID!, name: String, order: Int): MenuCategory!
    createMenuItem(input: MenuItemInput!): MenuItem!
    updateMenuItem(id: ID!, input: MenuItemInput!): MenuItem!
    deleteMenuItem(id: ID!): Boolean!
    setMenuItemAvailability(id: ID!, available: Boolean!): MenuItem!
    """Gestion: destaca (o deja de destacar) un producto en la carta."""
    setMenuItemFeatured(id: ID!, featured: Boolean!): MenuItem!
    createModifierGroup(input: ModifierGroupInput!): ModifierGroup!
    """Reemplaza nombre, limites y opciones. Las opciones que no vienen se eliminan."""
    updateModifierGroup(id: ID!, input: ModifierGroupInput!): ModifierGroup!
    """Elimina el grupo y lo quita de los productos que lo usaban."""
    deleteModifierGroup(id: ID!): Boolean!
  }
`;
