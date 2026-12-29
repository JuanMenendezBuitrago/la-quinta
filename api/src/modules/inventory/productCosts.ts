import { MenuCategory, MenuItem, ModifierGroup } from "../menu/model";
import { buildCostIndex, comboCost, comboScenarios, CostModifier, productCost, ProductCostResult } from "./cost";
import { OptionSupply, Preparation, Recipe, Supply } from "./model";

/** Todo lo que hace falta para costear la carta. */
export async function loadCostData() {
  const [items, categories, recipes, supplies, preparations, groups, optionSupplies] = await Promise.all([
    MenuItem.find().select("name categoryId priceCents available onlyInCombos comboItems modifiers").lean(),
    MenuCategory.find().select("name order").lean(),
    Recipe.find().lean(),
    Supply.find().select("name packQty packPriceCents").lean(),
    Preparation.find().lean(),
    ModifierGroup.find({ comboOf: null }).select("name minSelect options._id options.name options.priceDeltaCents").lean(),
    OptionSupply.find().lean(),
  ]);
  return { items, categories, recipes, supplies, preparations, groups, optionSupplies };
}
type CostData = Awaited<ReturnType<typeof loadCostData>>;

/** Coste de cada producto de la carta. Con `supplies`, a otros precios de los insumos (los de antes de una subida). */
export function computeProductCosts(data: CostData, supplies?: CostData["supplies"]) {
  const { items, categories, recipes, preparations, groups, optionSupplies } = data;
  const index = buildCostIndex(supplies ?? data.supplies, preparations);
  const recipeByItem = new Map(recipes.map((r) => [r.menuItemId.toString(), r]));
  const groupById = new Map(groups.map((g) => [g._id.toString(), g]));
  const supplyOfOption = new Map(optionSupplies.map((o) => [o.optionId.toString(), { supplyId: o.supplyId.toString(), qty: o.qty ?? null }]));
  // Con sus personalizaciones (las de los grupos a elegir de un combo no estan en groupById).
  const costed = new Map(
    items.map((item) => {
      const recipe = recipeByItem.get(item._id.toString());
      const modifiers: CostModifier[] = (item.modifiers ?? []).flatMap((m) => {
        const g = groupById.get(m.groupId.toString());
        if (!g) return [];
        return [{
          name: g.name,
          defaultOptionId: m.defaultOptionId?.toString() ?? null,
          minSelect: g.minSelect,
          options: g.options.map((o) => ({ id: o._id.toString(), name: o.name, priceDeltaCents: o.priceDeltaCents })),
        }];
      });
      const cost: ProductCostResult | null = recipe?.lines.length ? productCost(recipe.lines, modifiers, supplyOfOption, index) : null;
      return [item._id.toString(), { name: item.name, priceCents: item.priceCents, cost }];
    })
  );
  const categoryById = new Map(categories.map((c) => [c._id.toString(), c]));
  const round = (n: number) => Math.round(n * 100) / 100;

  return items
    .map((item) => {
      const category = categoryById.get(item.categoryId.toString());
      const base = {
        menuItemId: item._id.toString(),
        name: item.name,
        categoryId: item.categoryId.toString(),
        categoryName: category?.name ?? "",
        categoryOrder: category?.order ?? 0,
        priceCents: item.priceCents,
        available: item.available,
        onlyInCombos: !!item.onlyInCombos,
        isCombo: !!item.comboItems?.length,
      };
      if (item.comboItems?.length) {
        const combo = comboCost(item.comboItems, costed);
        const hasRecipe = item.comboItems.some((s) => s.menuItemIds.some((id) => costed.get(id.toString())?.cost));
        return {
          ...base,
          hasRecipe,
          costCents: hasRecipe ? round(combo.max) : null,
          costMinCents: hasRecipe ? round(combo.min) : null,
          recipeCents: null,
          takeawayExtraCents: round(combo.takeaway),
          separatePriceCents: combo.separate,
          missing: combo.missing,
          scenarios: hasRecipe ? comboScenarios(item.comboItems, costed) : [],
        };
      }
      const cost = costed.get(item._id.toString())!.cost;
      return {
        ...base,
        hasRecipe: !!cost,
        costCents: cost ? round(cost.cents) : null,
        costMinCents: cost ? round(cost.minCents) : null,
        recipeCents: cost ? round(cost.recipeCents) : null,
        takeawayExtraCents: round(cost?.takeawayCents ?? 0),
        separatePriceCents: null,
        missing: cost?.missing ?? [],
        scenarios: cost?.scenarios ?? [],
      };
    })
    .sort((a, b) => a.categoryOrder - b.categoryOrder || a.name.localeCompare(b.name, "es"));
}
