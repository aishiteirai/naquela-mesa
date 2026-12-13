import { inArray } from "drizzle-orm";
import { orders } from "./schema";
import type { PaymentStatus } from "./types";

/** Situações de pagamento em que o pedido existe para a loja (fila, histórico, métricas, impressão). */
export const STORE_VISIBLE_PAYMENT: readonly PaymentStatus[] = ["not_required", "approved", "refunded"];

/** Pedido online aguardando pagamento ou vencido sem pagar não chega à loja (D4). */
export function visibleToStore() {
  return inArray(orders.paymentStatus, [...STORE_VISIBLE_PAYMENT]);
}
