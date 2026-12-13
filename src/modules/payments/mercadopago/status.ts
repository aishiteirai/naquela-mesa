/** Como a tentativa conta para o pedido, a partir do status bruto do Mercado Pago. */
export type AttemptOutcome = "approved" | "waiting" | "failed" | "reversed";

export function attemptOutcome(status: string): AttemptOutcome {
  switch (status) {
    case "approved":
      return "approved";
    case "pending":
    case "in_process":
    case "authorized":
    case "in_mediation":
      return "waiting";
    case "refunded":
    case "charged_back":
      return "reversed";
    default:
      // rejected, cancelled e qualquer status novo: a tentativa não pagou.
      return "failed";
  }
}

const REJECTION_MESSAGES: Record<string, string> = {
  cc_rejected_bad_filled_card_number: "Confira o número do cartão.",
  cc_rejected_bad_filled_date: "Confira a data de validade do cartão.",
  cc_rejected_bad_filled_security_code: "Confira o código de segurança do cartão.",
  cc_rejected_bad_filled_other: "Confira os dados do cartão.",
  cc_rejected_insufficient_amount: "Cartão recusado: saldo ou limite insuficiente.",
  cc_rejected_call_for_authorize: "O banco pediu autorização: ligue para o emissor do cartão ou use outro cartão.",
  cc_rejected_card_disabled: "Cartão inativo. Ative com o banco ou use outro cartão.",
  cc_rejected_duplicated_payment: "Você já fez um pagamento igual agora há pouco. Use outro cartão ou pague com Pix.",
  cc_rejected_max_attempts: "Limite de tentativas atingido. Use outro cartão ou pague com Pix.",
  cc_rejected_invalid_installments: "O cartão não aceita esse número de parcelas.",
  cc_rejected_high_risk: "Pagamento recusado por segurança. Use outro cartão ou pague com Pix.",
  cc_rejected_blacklist: "Pagamento recusado. Use outro cartão ou pague com Pix.",
};

/** Mensagem em português para uma recusa de cartão (status_detail do Mercado Pago). */
export function rejectionMessage(statusDetail: string | null | undefined): string {
  return (statusDetail && REJECTION_MESSAGES[statusDetail]) ?? "Cartão recusado. Tente outro cartão ou pague com Pix.";
}

/** Reais com duas casas, como a API espera (`transaction_amount`). */
export function centsToAmount(cents: number): number {
  return Math.round(cents) / 100;
}
