import { Schema, model, Types } from "mongoose";

// foto: el sello por una foto de cliente aprobada (ver loyalty/redemption.ts, awardPhotoStamp).
export type LoyaltyReason = "pedido" | "canje" | "ajuste" | "foto";

/** Producto que justifica sellos de un movimiento: los de un pedido (modo por producto) o el de la foto. */
export interface LoyaltyItemDoc {
  menuItemId?: Types.ObjectId | null;
  name: string;
  stamps: number;
}

export interface LoyaltyTransactionDoc {
  _id: Types.ObjectId;
  customerId: Types.ObjectId;
  stamps: number; // positivo = ganados, negativo = canjeados
  reason: LoyaltyReason;
  orderId?: Types.ObjectId;
  // Movimientos hechos por el personal (ajustes y canjes en mostrador): quien y por que.
  staffId?: Types.ObjectId;
  note?: string;
  // Que productos dieron los sellos (pedido en modo por producto, o el producto de la foto). Vacio en
  // los pedidos por importe o por pedido, en los ajustes y en los movimientos de antes de existir.
  items?: LoyaltyItemDoc[];
  createdAt: Date;
}

// Ledger de movimientos: nunca se edita ni se borra una fila, y el saldo
// siempre se deriva sumando el historico (ver loyalty/resolvers.ts). Es la
// unica forma de poder auditar un "me faltan sellos" sin adivinar que paso.
const loyaltyTransactionSchema = new Schema<LoyaltyTransactionDoc>({
  customerId: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
  stamps: { type: Number, required: true },
  reason: { type: String, enum: ["pedido", "canje", "ajuste", "foto"], required: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order" },
  staffId: { type: Schema.Types.ObjectId, ref: "StaffUser" },
  note: { type: String, trim: true, maxlength: 200 },
  items: {
    type: [
      new Schema<LoyaltyItemDoc>(
        { menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem" }, name: { type: String, required: true }, stamps: { type: Number, required: true, min: 1 } },
        { _id: false }
      ),
    ],
    default: undefined,
  },
  createdAt: { type: Date, default: () => new Date() },
});

export const LoyaltyTransaction = model<LoyaltyTransactionDoc>(
  "LoyaltyTransaction",
  loyaltyTransactionSchema
);

// Como se ganan los sellos con los pedidos y cuantos hacen falta para canjear se editan en
// Configuracion (settings: stampsMode..., rewardThresholdStamps). Cambiarlo solo afecta a los
// pedidos cerrados despues: los sellos ya ganados quedan en el ledger tal cual.
export const LOYALTY_RULES = {
  stampsPerApprovedPhoto: 1, // por foto de cliente aprobada (una vez por producto y pedido)
};
