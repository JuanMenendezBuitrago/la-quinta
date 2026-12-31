import { mergeTypeDefs, mergeResolvers } from "@graphql-tools/merge";
import { makeExecutableSchema } from "@graphql-tools/schema";

import { usersTypeDefs } from "../modules/users/schema";
import { usersResolvers } from "../modules/users/resolvers";
import { menuTypeDefs } from "../modules/menu/schema";
import { menuResolvers } from "../modules/menu/resolvers";
import { ordersTypeDefs } from "../modules/orders/schema";
import { ordersResolvers } from "../modules/orders/resolvers";
import { loyaltyTypeDefs } from "../modules/loyalty/schema";
import { loyaltyResolvers } from "../modules/loyalty/resolvers";
import { settingsTypeDefs } from "../modules/settings/schema";
import { settingsResolvers } from "../modules/settings/resolvers";
import { privacyTypeDefs } from "../modules/privacy/schema";
import { privacyResolvers } from "../modules/privacy/resolvers";
import { customersTypeDefs } from "../modules/customers/schema";
import { customersResolvers } from "../modules/customers/resolvers";
import { heroTypeDefs } from "../modules/hero/schema";
import { heroResolvers } from "../modules/hero/resolvers";
import { inventoryTypeDefs } from "../modules/inventory/schema";
import { inventoryResolvers } from "../modules/inventory/resolvers";
import { shoppingResolvers, shoppingTypeDefs } from "../modules/inventory/shopping";
import { coffeeTypeDefs } from "../modules/coffee/schema";
import { coffeeResolvers } from "../modules/coffee/resolvers";
import { newsletterTypeDefs } from "../modules/newsletter/schema";
import { newsletterResolvers } from "../modules/newsletter/resolvers";
import { cashTypeDefs } from "../modules/cash/schema";
import { cashResolvers } from "../modules/cash/resolvers";
import { reviewsTypeDefs } from "../modules/reviews/schema";
import { photosTypeDefs } from "../modules/photos/schema";
import { photosResolvers } from "../modules/photos/resolvers";
import { reviewsResolvers } from "../modules/reviews/resolvers";
import { expensesTypeDefs } from "../modules/expenses/schema";
import { expensesResolvers } from "../modules/expenses/resolvers";
import { shiftsTypeDefs } from "../modules/shifts/schema";
import { shiftsResolvers } from "../modules/shifts/resolvers";
import { tasksTypeDefs } from "../modules/tasks/schema";
import { tasksResolvers } from "../modules/tasks/resolvers";
import { competitorsTypeDefs } from "../modules/competitors/schema";
import { competitorsResolvers } from "../modules/competitors/resolvers";
import { costsTypeDefs } from "../modules/costs/schema";
import { costsResolvers } from "../modules/costs/resolvers";
import { suppliersTypeDefs } from "../modules/suppliers/schema";
import { suppliersResolvers } from "../modules/suppliers/resolvers";
import { payrollTypeDefs } from "../modules/payroll/schema";
import { payrollResolvers } from "../modules/payroll/resolvers";
import { operatingTypeDefs } from "../modules/operating/schema";
import { operatingResolvers } from "../modules/operating/resolvers";
import { pricingTypeDefs } from "../modules/pricing/schema";
import { pricingResolvers } from "../modules/pricing/resolvers";
import { instagramTypeDefs } from "../modules/instagram/schema";
import { instagramResolvers } from "../modules/instagram/resolvers";

// Tipos raiz: cada modulo los extiende con "extend type Query { ... }" etc.
const rootTypeDefs = /* GraphQL */ `
  type Query {
    _health: String!
  }
  type Mutation {
    _noop: Boolean
  }
  type Subscription {
    _noop: Boolean
  }
`;

const typeDefs = mergeTypeDefs([
  rootTypeDefs,
  usersTypeDefs,
  menuTypeDefs,
  ordersTypeDefs,
  loyaltyTypeDefs,
  settingsTypeDefs,
  privacyTypeDefs,
  customersTypeDefs,
  heroTypeDefs,
  inventoryTypeDefs,
  shoppingTypeDefs,
  coffeeTypeDefs,
  newsletterTypeDefs,
  cashTypeDefs,
  reviewsTypeDefs,
  photosTypeDefs,
  expensesTypeDefs,
  shiftsTypeDefs,
  tasksTypeDefs,
  competitorsTypeDefs,
  suppliersTypeDefs,
  costsTypeDefs,
  payrollTypeDefs,
  operatingTypeDefs,
  pricingTypeDefs,
  instagramTypeDefs,
]);

const resolvers = mergeResolvers([
  { Query: { _health: () => "ok" } },
  usersResolvers,
  menuResolvers,
  ordersResolvers,
  loyaltyResolvers,
  settingsResolvers,
  privacyResolvers,
  customersResolvers,
  heroResolvers,
  inventoryResolvers,
  shoppingResolvers,
  coffeeResolvers,
  newsletterResolvers,
  cashResolvers,
  reviewsResolvers,
  photosResolvers,
  expensesResolvers,
  shiftsResolvers,
  tasksResolvers,
  competitorsResolvers,
  suppliersResolvers,
  costsResolvers,
  payrollResolvers,
  operatingResolvers,
  pricingResolvers,
  instagramResolvers,
]);

export const schema = makeExecutableSchema({ typeDefs, resolvers });
