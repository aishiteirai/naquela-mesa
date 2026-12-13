export const AUDIT_ACTIONS = [
  "store_created",
  "invite_link_created",
  "support_session_started", "support_session_ended",
  "online_payments_allowed",
  "online_payments_revoked",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_LABELS: Record<AuditAction, string> = {
  store_created: "Loja criada",
  invite_link_created: "Link de acesso gerado",
  support_session_started: "Acesso de suporte iniciado",
  support_session_ended: "Acesso de suporte encerrado",
  online_payments_allowed: "Pagamento online liberado",
  online_payments_revoked: "Pagamento online bloqueado",
};
