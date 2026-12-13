import { MercadoPagoError, type CreatePaymentBody, type MercadoPagoApi, type ProviderPayment } from "./client";

type Stored = ProviderPayment & { body: CreatePaymentBody; refunds: number };

/**
 * Mercado Pago em memória para testes de integração. Cartão: token "approved" aprova, "pending" fica em
 * análise, qualquer outro recusa por saldo. Pix nasce pendente; `approve(id)` simula o pagamento.
 */
export function createFakeMercadoPago() {
  const payments = new Map<string, Stored>();
  const byIdempotency = new Map<string, string>();
  let seq = 1000;
  const calls = { createPayment: 0, getPayment: 0, refund: 0, refreshToken: 0 };
  const state = { failRefund: false, unauthorized: false, refreshFails: false };

  const api: MercadoPagoApi = {
    async exchangeCode(code) {
      if (code !== "codigo-valido") throw new MercadoPagoError("rejected", 400, "invalid_grant");
      return { accessToken: "APP_USR-access", refreshToken: "TG-refresh", expiresInSec: 15_552_000, userId: "777", publicKey: "APP_USR-public" };
    },
    async refreshToken() {
      calls.refreshToken += 1;
      if (state.refreshFails) throw new MercadoPagoError("rejected", 400, "invalid_grant");
      return { accessToken: "APP_USR-access-2", refreshToken: "TG-refresh-2", expiresInSec: 15_552_000, userId: "777", publicKey: "APP_USR-public" };
    },
    async getMe() {
      return { id: "777", label: "Pizzaria Teste (vendas@exemplo.com)" };
    },
    async createPayment(_token, body, idempotencyKey) {
      calls.createPayment += 1;
      if (state.unauthorized) throw new MercadoPagoError("unauthorized", 401, "invalid token");
      const repeated = byIdempotency.get(idempotencyKey);
      if (repeated) return payments.get(repeated)!;
      const id = String((seq += 1));
      const status = body.kind === "pix" ? "pending" : body.token === "approved" ? "approved" : body.token === "pending" ? "in_process" : "rejected";
      const stored: Stored = {
        id,
        status,
        statusDetail: status === "rejected" ? "cc_rejected_insufficient_amount" : null,
        amountCents: body.amountCents,
        cardLastFour: body.kind === "card" ? "4242" : null,
        pixQrCode: body.kind === "pix" ? `00020126pix-${id}` : null,
        pixQrCodeBase64: body.kind === "pix" ? "iVBORw0KGgo=" : null,
        expiresAt: body.kind === "pix" ? body.expiresAt : null,
        body,
        refunds: 0,
      };
      payments.set(id, stored);
      byIdempotency.set(idempotencyKey, id);
      return stored;
    },
    async getPayment(_token, id) {
      calls.getPayment += 1;
      const stored = payments.get(id);
      if (!stored) throw new MercadoPagoError("rejected", 404, "not found");
      return stored;
    },
    async refundPayment(_token, id) {
      calls.refund += 1;
      if (state.failRefund) throw new MercadoPagoError("unavailable", 500, "refund failed");
      const stored = payments.get(id)!;
      stored.refunds += 1;
      stored.status = "refunded";
    },
  };

  return {
    api,
    calls,
    state,
    payments,
    approve(id: string) {
      payments.get(id)!.status = "approved";
    },
    last(): Stored | undefined {
      return [...payments.values()].at(-1);
    },
  };
}
