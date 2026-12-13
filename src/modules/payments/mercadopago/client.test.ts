import { describe, expect, it } from "vitest";
import { formatProviderDate, parsePayment, paymentRequestBody } from "./client";

describe("cliente do Mercado Pago", () => {
  it("monta o corpo do Pix com validade e valor em reais", () => {
    const body = paymentRequestBody({
      kind: "pix",
      amountCents: 5490,
      description: "Pedido #0001 - Pizzaria",
      payer: { email: "cliente@exemplo.com" },
      externalReference: "pedido-1",
      notificationUrl: "https://app.test/api/pagamentos/mercadopago/webhook",
      expiresAt: new Date("2026-12-13T20:15:00.000Z"),
    });
    expect(body).toEqual({
      transaction_amount: 54.9,
      description: "Pedido #0001 - Pizzaria",
      payer: { email: "cliente@exemplo.com" },
      external_reference: "pedido-1",
      notification_url: "https://app.test/api/pagamentos/mercadopago/webhook",
      payment_method_id: "pix",
      date_of_expiration: "2026-12-13T20:15:00.000+00:00",
    });
  });

  it("monta o corpo do cartão com o token do Brick e sem notification_url local", () => {
    const body = paymentRequestBody({
      kind: "card",
      amountCents: 1000,
      description: "Pedido",
      payer: { email: "c@e.com", identification: { type: "CPF", number: "12345678909" } },
      externalReference: "pedido-2",
      notificationUrl: null,
      token: "tok",
      paymentMethodId: "visa",
      issuerId: "25",
      installments: 1,
    });
    expect(body).toMatchObject({ token: "tok", payment_method_id: "visa", issuer_id: 25, installments: 1, transaction_amount: 10 });
    expect(body).not.toHaveProperty("notification_url");
  });

  it("lê o pagamento com QR do Pix e final do cartão", () => {
    expect(
      parsePayment({
        id: 987,
        status: "pending",
        status_detail: "pending_waiting_transfer",
        transaction_amount: 54.9,
        date_of_expiration: "2026-12-13T20:15:00.000-03:00",
        point_of_interaction: { transaction_data: { qr_code: "000201...", qr_code_base64: "iVBOR" } },
      }),
    ).toEqual({
      id: "987",
      status: "pending",
      statusDetail: "pending_waiting_transfer",
      amountCents: 5490,
      cardLastFour: null,
      pixQrCode: "000201...",
      pixQrCodeBase64: "iVBOR",
      expiresAt: new Date("2026-12-13T23:15:00.000Z"),
    });
    expect(parsePayment({ id: "1", status: "approved", card: { last_four_digits: "4242" } }).cardLastFour).toBe("4242");
  });

  it("formata data com fuso explícito", () => {
    expect(formatProviderDate(new Date("2026-01-02T03:04:05.006Z"))).toBe("2026-01-02T03:04:05.006+00:00");
  });
});
