import { MenuItem } from "./model";

/**
 * «Va bien con» de partida, sacado de los pedidos del 18-nov al 12-dic de 2026 (lo que mas se pide
 * junto: cafe con torta, capuccino con palito de queso...) y de lo que encaja aunque aun no se pida
 * (chocolate con almojabana, chai con rollo de canela, un metodo con la bolsa de cafe). Gestion lo
 * cambia en Carta. Por nombre: el que no exista se salta.
 */
const DRINK_SWEET = ["Alfajores", "Galletas (3 Sabores)"];
const SAVORY = ["Pastel de Pollo", "Empanadas", "Palito de Queso"];
const LIQUOR_COFFEE = ["Torta Vasca", "Brownies (2 Sabores)"];
const METHOD = ["Torta Vasca", "Torta Almojábana", "Café La Marquesa - Lavado 250 g"];
const BEER = ["Empanadas argentinas", "Palito de Queso", "Empanadas"];
const COCKTAIL = ["Empanadas argentinas", "Palito de Queso"];
const SAVORY_BAKE = ["Capuccino", "Americano Sencillo", "Soda Bretaña"];
const CAKE = ["Americano Sencillo", "Bola de helado", "Capuccino"];
const BRUNCH = ["Naranja", "Capuccino"];
const LEMONADE = ["Empanadas", "Waffle de Jamón Serrano"];
const SODA = ["Empanadas", "Pastel de Pollo"];

export const INITIAL_PAIRINGS: Record<string, string[]> = {
  // Bebidas calientes
  Espresso: [...DRINK_SWEET, "Agua Con Gas 300ml"],
  "Espresso Doble": [...DRINK_SWEET, "Agua Con Gas 300ml"],
  "Americano Sencillo": ["Torta de Chocolate", "Rollos de Canela", "Palito de Queso"],
  "Americano Doble": ["Torta Vasca", "Rollos de Canela", "Pastel 3 Quesos"],
  Macchiato: [...DRINK_SWEET, "Croissant de pistacho"],
  Capuccino: ["Palito de Queso", "Pastel 3 Quesos", "Croissant de pistacho"],
  "Capuccino (Licor)": LIQUOR_COFFEE,
  Carajillo: LIQUOR_COFFEE,
  "Capuccino Irlandés": LIQUOR_COFFEE,
  Latte: ["Rollos de Canela", "Croissant de pistacho", "Palito de Queso"],
  Mocha: ["Brownies (2 Sabores)", "Torta de Chocolate", "Chantilly"],
  Chocolate: ["Torta Almojábana", "Pastel 3 Quesos", "Palito de Queso"],
  // Especiales y frias
  "Orange Coffee": ["Torta de Zanahoria", "Pastel 3 Quesos"],
  "Cold Brew": ["Croissant Relleno (Jamón Serrano)", "Empanadas argentinas"],
  "Espresso Tonic": ["Croissant Relleno (Jamón Serrano)", "Empanadas argentinas"],
  "Iced Matcha Fresa": ["Croissant Chocoberry", "Alfajores"],
  "Frappé de Café": ["Brownies (2 Sabores)", "Galletas (3 Sabores)", "Caramelo"],
  Affogato: ["Bola de helado", "Brownies (2 Sabores)", "Galletas (3 Sabores)"],
  "Malteada de Café": ["Waffles (Frutas & Helado)", "Brownies (2 Sabores)"],
  Malteadas: ["Waffles (Frutas & Helado)", "Brownies (2 Sabores)"],
  "Opera con Licor": ["Torta Vasca", "Brownies (2 Sabores)"],
  "Iced Latte": ["Rollos de Canela", "Brownies (2 Sabores)"],
  "Aerocano Panela": ["Pastel de Pollo", "Empanadas"],
  Milo: ["Palito de Queso", "Galletas (3 Sabores)"],
  "Mocha Frío": ["Brownies (2 Sabores)", "Chantilly"],
  "Americano Sencillo Frío": ["Empanadas", "Croissant de pistacho"],
  "Americano Doble Frío": ["Empanadas", "Croissant de pistacho"],
  // Tes e infusiones
  Matcha: ["Alfajores", "Croissant de pistacho"],
  "Té Chai": ["Rollos de Canela", "Torta de Zanahoria"],
  "Infusión Hierbabuena & Jengibre": ["Croissant de pistacho", "Alfajores"],
  "Frutos Amarillos": ["Torta Red Velvet", "Alfajores"],
  "Frutos Rojos": ["Torta Red Velvet", "Alfajores"],
  // Jugos
  Fresa: SAVORY,
  Mora: SAVORY,
  Mango: SAVORY,
  Naranja: ["Croissant Relleno (Jamón Serrano)", "Pastel 3 Quesos"],
  Mandarina: ["Croissant Relleno (Jamón Serrano)", "Pastel 3 Quesos"],
  "Limonada de Coco": LEMONADE,
  "Limonada de Cereza": LEMONADE,
  "Limonada de Hierbabuena": LEMONADE,
  // Metodos
  Chemex: METHOD,
  V60: METHOD,
  Clever: METHOD,
  "Prensa Francesa": METHOD,
  // Platos
  "Waffle de Jamón Serrano": BRUNCH,
  "Waffles (Frutas & Helado)": ["Americano Sencillo", "Capuccino"],
  Tostadas: BRUNCH,
  "Croissant Relleno (Jamón Serrano)": BRUNCH,
  "Croissant Relleno (Salami)": BRUNCH,
  "Croissant Chocoberry": ["Latte", "Iced Matcha Fresa"],
  // Horneados y dulces
  "Pastel de Pollo": SAVORY_BAKE,
  "Pastel 3 Quesos": SAVORY_BAKE,
  "Palito de Queso": SAVORY_BAKE,
  Empanadas: SAVORY_BAKE,
  "Empanadas argentinas": ["Club Colombia", "Cold Brew"],
  "Croissant de pistacho": ["Capuccino", "Latte"],
  "Croissant Galleta": ["Latte", "Americano Sencillo"],
  "Rollos de Canela": ["Latte", "Té Chai"],
  "Galletas (3 Sabores)": ["Americano Sencillo", "Milo"],
  "Brownies (2 Sabores)": ["Bola de helado", "Milo", "Latte"],
  Alfajores: ["Americano Sencillo", "Espresso"],
  "Torta de Chocolate": CAKE,
  "Torta Red Velvet": CAKE,
  "Torta Vasca": CAKE,
  "Torta de Zanahoria": CAKE,
  "Torta Almojábana": ["Chocolate", "Americano Sencillo"],
  // Bebidas
  "Soda Bretaña": SODA,
  "Soda Hatsu": SODA,
  "Soda saborizada": SODA,
  "Coca Cola": SODA,
  "Cerveza Artesanal": BEER,
  Poker: BEER,
  "Club Colombia": BEER,
  Stella: BEER,
  "Shot Ron 5 Años": ["Brownies (2 Sabores)"],
  "Shot Ron 8 Años": ["Brownies (2 Sabores)"],
  "Copa de Vino": ["Torta Vasca", "Pastel 3 Quesos"],
  "Gin & Tonic (Copa Balón)": COCKTAIL,
  "Margarita (Copa Marg)": COCKTAIL,
  "Moscow Mule (Rockero)": COCKTAIL,
  Mimosa: ["Waffle de Jamón Serrano", "Croissant Relleno (Jamón Serrano)"],
};

/**
 * Pone el «Va bien con» de partida una sola vez en la vida de la base de datos (marca en
 * "migrations"), y solo en los productos que no tengan ninguno: no pisa lo que ya puso Gestion.
 */
export async function seedPairingsOnce() {
  const db = MenuItem.db.db;
  if (!db) return;
  const marker = await db
    .collection("migrations")
    .updateOne({ name: "menu-initial-pairings" }, { $setOnInsert: { appliedAt: new Date() } }, { upsert: true });
  if (!marker.upsertedCount) return;
  const items = await MenuItem.find().select("name pairings").lean();
  const idByName = new Map(items.map((i) => [i.name, i._id]));
  let updated = 0;
  for (const item of items) {
    const names = INITIAL_PAIRINGS[item.name];
    if (!names || item.pairings?.length) continue;
    const ids = names.map((n) => idByName.get(n)).filter((id): id is NonNullable<typeof id> => !!id && !id.equals(item._id));
    if (!ids.length) continue;
    await MenuItem.updateOne({ _id: item._id }, { $set: { pairings: ids } });
    updated++;
  }
  console.log(`[menu] «Va bien con» de partida en ${updated} productos`);
}
