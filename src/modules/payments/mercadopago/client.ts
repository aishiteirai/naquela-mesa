import { getEnv } from "@/shared/env";
import { centsToAmount } from "./status";

const DEFAULT_API_BASE = "https://api.mercadopago.com";
const TIMEOUT_MS = 10_000;

export type TokenResponse = {
  accessToken: string;
  refreshToken: string;
  expiresInSec: number;
  userId: string;
  publicKey: string;
};

export type ProviderPayment = {
  id: string;
  status: string;
  statusDetail: string | null;
  amountCents: number;
  cardLastFour: string | null;
  pixQrCode: string | null;
  pixQrCodeBase64: string | null;
  expiresAt: Date | null;
};

type Payer = { email: string; identification?: { type: string; number: string } };

export type CreatePaymentBody =
  | { kind: "pix"; amountCents: number; description: string; payer: Payer; externalReference: string; notificationUrl: string | null; expiresAt: Date }
  | {
      kind: "card";
      amountCents: number;
      description: string;
      payer: Payer;
      externalReference: string;
      notificationUrl: string | null;
      token: string;
      paymentMethodId: string;
      issuerId: string | null;
      installments: number;
    };

/** API do Mercado Pago usada pelo Naquela Mesa. Os testes trocam a implementação por uma falsa. */
export interface MercadoPagoApi {
  exchangeCode(code: string, redirectUri: string): Promise<TokenResponse>;
  refreshToken(refreshToken: string): Promise<TokenResponse>;
  getMe(accessToken: string): Promise<{ id: string; label: string }>;
  createPayment(accessToken: string, body: CreatePaymentBody, idempotencyKey: string): Promise<ProviderPayment>;
  getPayment(accessToken: string, paymentId: string): Promise<ProviderPayment>;
  refundPayment(accessToken: string, paymentId: string, idempotencyKey: string): Promise<void>;
}

/** Falha de chamada ao Mercado Pago. `kind` separa credencial inválida, recusa do pedido e indisponibilidade. */
export class MercadoPagoError extends Error {
  readonly kind: "unauthorized" | "rejected" | "unavailable";
  readonly status: number | null;

  constructor(kind: MercadoPagoError["kind"], status: number | null, message: string) {
    super(message);
    this.name = "MercadoPagoError";
    this.kind = kind;
    this.status = status;
  }
}

/** Data com fuso explícito, no formato que a API aceita (`2026-12-13T20:15:00.000+00:00`). */
export function formatProviderDate(date: Date): string {
  return date.toISOString().replace("Z", "+00:00");
}

type RawPayment = {
  id: number | string;
  status: string;
  status_detail?: string | null;
  transaction_amount?: number;
  date_of_expiration?: string | null;
  card?: { last_four_digits?: string | null } | null;
  point_of_interaction?: { transaction_data?: { qr_code?: string | null; qr_code_base64?: string | null } | null } | null;
};

export function parsePayment(raw: RawPayment): ProviderPayment {
  const data = raw.point_of_interaction?.transaction_data;
  return {
    id: String(raw.id),
    status: raw.status,
    statusDetail: raw.status_detail ?? null,
    amountCents: Math.round((raw.transaction_amount ?? 0) * 100),
    cardLastFour: raw.card?.last_four_digits ?? null,
    pixQrCode: data?.qr_code ?? null,
    pixQrCodeBase64: data?.qr_code_base64 ?? null,
    expiresAt: raw.date_of_expiration ? new Date(raw.date_of_expiration) : null,
  };
}

type RawToken = { access_token: string; refresh_token: string; expires_in: number; user_id: number | string; public_key: string };

function parseToken(raw: RawToken): TokenResponse {
  return {
    accessToken: raw.access_token,
    refreshToken: raw.refresh_token,
    expiresInSec: raw.expires_in,
    userId: String(raw.user_id),
    publicKey: raw.public_key,
  };
}

export function paymentRequestBody(body: CreatePaymentBody): Record<string, unknown> {
  const common = {
    transaction_amount: centsToAmount(body.amountCents),
    description: body.description,
    payer: body.payer,
    external_reference: body.externalReference,
    ...(body.notificationUrl ? { notification_url: body.notificationUrl } : {}),
  };
  if (body.kind === "pix") return { ...common, payment_method_id: "pix", date_of_expiration: formatProviderDate(body.expiresAt) };
  return {
    ...common,
    token: body.token,
    payment_method_id: body.paymentMethodId,
    installments: body.installments,
    ...(body.issuerId ? { issuer_id: Number(body.issuerId) || body.issuerId } : {}),
  };
}

function httpApi(base: string, clientId: string, clientSecret: string): MercadoPagoApi {
  async function call<T>(path: string, init: { method: "GET" | "POST"; token?: string; body?: unknown; idempotencyKey?: string }): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${base}${path}`, {
        method: init.method,
        headers: {
          "content-type": "application/json",
          ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
          ...(init.idempotencyKey ? { "x-idempotency-key": init.idempotencyKey } : {}),
        },
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
        cache: "no-store",
      });
    } catch {
      throw new MercadoPagoError("unavailable", null, `Mercado Pago não respondeu (${init.method} ${path.split("?")[0]})`);
    }
    if (response.ok) return (await response.json()) as T;

    // Mensagem do Mercado Pago só com campos descritivos (nunca ecoa o corpo enviado).
    const detail = (await response.json().catch(() => null)) as { message?: string; error?: string } | null;
    const message = `Mercado Pago ${response.status} em ${path.split("?")[0]}: ${detail?.message ?? detail?.error ?? "erro"}`;
    if (response.status === 401 || response.status === 403) throw new MercadoPagoError("unauthorized", response.status, message);
    if (response.status >= 500 || response.status === 429) throw new MercadoPagoError("unavailable", response.status, message);
    throw new MercadoPagoError("rejected", response.status, message);
  }

  return {
    async exchangeCode(code, redirectUri) {
      const raw = await call<RawToken>("/oauth/token", {
        method: "POST",
        body: { client_id: clientId, client_secret: clientSecret, grant_type: "authorization_code", code, redirect_uri: redirectUri },
      });
      return parseToken(raw);
    },
    async refreshToken(refreshToken) {
      const raw = await call<RawToken>("/oauth/token", {
        method: "POST",
        body: { client_id: clientId, client_secret: clientSecret, grant_type: "refresh_token", refresh_token: refreshToken },
      });
      return parseToken(raw);
    },
    async getMe(accessToken) {
      const me = await call<{ id: number | string; nickname?: string; email?: string; first_name?: string; last_name?: string }>("/users/me", {
        method: "GET",
        token: accessToken,
      });
      const name = [me.first_name, me.last_name].filter(Boolean).join(" ") || me.nickname || "Conta Mercado Pago";
      return { id: String(me.id), label: me.email ? `${name} (${me.email})` : name };
    },
    async createPayment(accessToken, body, idempotencyKey) {
      return parsePayment(await call<RawPayment>("/v1/payments", { method: "POST", token: accessToken, body: paymentRequestBody(body), idempotencyKey }));
    },
    async getPayment(accessToken, paymentId) {
      return parsePayment(await call<RawPayment>(`/v1/payments/${encodeURIComponent(paymentId)}`, { method: "GET", token: accessToken }));
    },
    async refundPayment(accessToken, paymentId, idempotencyKey) {
      await call<unknown>(`/v1/payments/${encodeURIComponent(paymentId)}/refunds`, { method: "POST", token: accessToken, body: {}, idempotencyKey });
    },
  };
}

let override: MercadoPagoApi | null = null;

/** Só para testes de integração: troca a API real por uma falsa (null volta para a real). */
export function setMercadoPagoApiForTests(api: MercadoPagoApi | null): void {
  override = api;
}

export function mercadoPagoApi(): MercadoPagoApi {
  if (override) return override;
  const env = getEnv();
  if (!env.MP_CLIENT_ID || !env.MP_CLIENT_SECRET) throw new MercadoPagoError("unavailable", null, "Mercado Pago não configurado (MP_CLIENT_ID/MP_CLIENT_SECRET)");
  return httpApi(env.MP_API_BASE_URL ?? DEFAULT_API_BASE, env.MP_CLIENT_ID, env.MP_CLIENT_SECRET);
}
