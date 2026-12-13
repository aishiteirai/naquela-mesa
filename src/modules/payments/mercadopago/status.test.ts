import { describe, expect, it } from "vitest";
import { attemptOutcome, centsToAmount, rejectionMessage } from "./status";

describe("status do Mercado Pago", () => {
  it("classifica os status da tentativa", () => {
    expect(attemptOutcome("approved")).toBe("approved");
    expect(attemptOutcome("pending")).toBe("waiting");
    expect(attemptOutcome("in_process")).toBe("waiting");
    expect(attemptOutcome("rejected")).toBe("failed");
    expect(attemptOutcome("cancelled")).toBe("failed");
    expect(attemptOutcome("refunded")).toBe("reversed");
    expect(attemptOutcome("status_novo")).toBe("failed");
  });

  it("traduz recusas conhecidas e tem mensagem padrão", () => {
    expect(rejectionMessage("cc_rejected_insufficient_amount")).toBe("Cartão recusado: saldo ou limite insuficiente.");
    expect(rejectionMessage("cc_rejected_other_reason")).toBe("Cartão recusado. Tente outro cartão ou pague com Pix.");
    expect(rejectionMessage(null)).toBe("Cartão recusado. Tente outro cartão ou pague com Pix.");
  });

  it("converte centavos em reais", () => {
    expect(centsToAmount(5490)).toBe(54.9);
    expect(centsToAmount(1)).toBe(0.01);
  });
});
