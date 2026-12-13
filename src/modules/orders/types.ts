export const ORDER_STATUSES = ["received", "preparing", "out_for_delivery", "ready", "completed", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const FULFILLMENTS = ["delivery", "pickup", "dine_in"] as const;
export type Fulfillment = (typeof FULFILLMENTS)[number];

export const PAYMENT_METHODS = ["cash", "card_on_delivery", "pix", "on_pickup", "pix_online", "card_online"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Formas pagas no site (Mercado Pago da loja); as demais são pagas na entrega, no balcão ou na mesa. */
export const ONLINE_PAYMENT_METHODS = ["pix_online", "card_online"] as const satisfies readonly PaymentMethod[];
export type OnlinePaymentMethod = (typeof ONLINE_PAYMENT_METHODS)[number];

export function isOnlinePayment(method: PaymentMethod): method is OnlinePaymentMethod {
  return (ONLINE_PAYMENT_METHODS as readonly PaymentMethod[]).includes(method);
}

/**
 * Situação do pagamento do pedido. `not_required`: pago fora do site. `pending`: aguardando o Mercado Pago
 * (o pedido ainda não aparece para a loja). `expired`: venceu sem pagamento. `refunded`: estornado ao cancelar.
 */
export const PAYMENT_STATUSES = ["not_required", "pending", "approved", "expired", "refunded"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_CHANNELS = ["web", "whatsapp"] as const;
export type OrderChannel = (typeof ORDER_CHANNELS)[number];

export type OrderAddress = {
  street: string;
  number: string;
  complement: string | null;
  neighborhood: string;
  city: string | null;
  zipCode: string | null;
  reference: string | null;
};

/** Teto de valores em centavos (R$ 1.000.000,00) — mantém tudo dentro de `integer` do Postgres. */
export const MAX_ORDER_CENTS = 100_000_000;
