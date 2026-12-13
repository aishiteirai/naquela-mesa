import { eq, inArray, sql } from "drizzle-orm";
import { db } from "@/shared/db/client";
import { DomainError } from "@/shared/errors";
import { getEnv } from "@/shared/env";
import { decryptSecret, encryptSecret } from "./crypto";
import { mercadoPagoApi, MercadoPagoError, type TokenResponse } from "./mercadopago/client";
import { storePaymentAccounts } from "./schema";

/** Renova o token quando faltar menos que isto para vencer (o do Mercado Pago dura 180 dias). */
const REFRESH_BEFORE_MS = 7 * 24 * 60 * 60 * 1000;

export type PaymentAccountView = {
  status: "active" | "needs_reconnect";
  label: string;
  pixEnabled: boolean;
  cardEnabled: boolean;
  connectedAt: Date;
};

/** O que o checkout oferece de pagamento online agora (tudo falso quando indisponível). */
export type OnlinePaymentOptions = { pix: boolean; card: boolean; publicKey: string | null };

export const NO_ONLINE_PAYMENTS: OnlinePaymentOptions = { pix: false, card: false, publicKey: null };

export function paymentsEnabled(): boolean {
  return getEnv().PAYMENTS_ENABLED === "1";
}

function tokenKey(): string {
  const key = getEnv().PAYMENT_TOKEN_KEY;
  if (!key) throw new MercadoPagoError("unavailable", null, "PAYMENT_TOKEN_KEY não configurada");
  return key;
}

export async function getPaymentAccount(storeId: string): Promise<PaymentAccountView | null> {
  const [row] = await db
    .select({
      status: storePaymentAccounts.status,
      label: storePaymentAccounts.accountLabel,
      pixEnabled: storePaymentAccounts.pixEnabled,
      cardEnabled: storePaymentAccounts.cardEnabled,
      connectedAt: storePaymentAccounts.connectedAt,
    })
    .from(storePaymentAccounts)
    .where(eq(storePaymentAccounts.storeId, storeId))
    .limit(1);
  return row ?? null;
}

/** Situação da conta Mercado Pago de várias lojas (tela do super admin). Loja sem conta fica fora do mapa. */
export async function getPaymentAccountStatuses(storeIds: string[]): Promise<Map<string, PaymentAccountView["status"]>> {
  if (storeIds.length === 0) return new Map();
  const rows = await db
    .select({ storeId: storePaymentAccounts.storeId, status: storePaymentAccounts.status })
    .from(storePaymentAccounts)
    .where(inArray(storePaymentAccounts.storeId, storeIds));
  return new Map(rows.map((row) => [row.storeId, row.status]));
}

/**
 * Única regra de disponibilidade: plataforma ligada, loja liberada pelo super admin e conta ativa.
 * Usada pelo checkout (o que mostrar) e pelo servidor (o que aceitar).
 */
export async function getOnlinePaymentOptions(store: { id: string; onlinePaymentsAllowed: boolean }): Promise<OnlinePaymentOptions> {
  if (!paymentsEnabled() || !store.onlinePaymentsAllowed) return NO_ONLINE_PAYMENTS;
  const [row] = await db
    .select({
      status: storePaymentAccounts.status,
      publicKey: storePaymentAccounts.publicKey,
      pixEnabled: storePaymentAccounts.pixEnabled,
      cardEnabled: storePaymentAccounts.cardEnabled,
    })
    .from(storePaymentAccounts)
    .where(eq(storePaymentAccounts.storeId, store.id))
    .limit(1);
  if (!row || row.status !== "active") return NO_ONLINE_PAYMENTS;
  return { pix: row.pixEnabled, card: row.cardEnabled, publicKey: row.publicKey };
}

function tokenColumns(token: TokenResponse, now: Date) {
  const key = tokenKey();
  return {
    accessTokenEnc: encryptSecret(token.accessToken, key),
    refreshTokenEnc: encryptSecret(token.refreshToken, key),
    tokenExpiresAt: new Date(now.getTime() + token.expiresInSec * 1000),
    publicKey: token.publicKey,
  };
}

/** Troca o código do OAuth pelos tokens e grava a conta. Reconectar mantém as chaves Pix/Cartão escolhidas. */
export async function connectPaymentAccount(storeId: string, code: string, redirectUri: string, now: Date = new Date()): Promise<PaymentAccountView> {
  const api = mercadoPagoApi();
  const token = await api.exchangeCode(code, redirectUri);
  const me = await api.getMe(token.accessToken);
  const columns = tokenColumns(token, now);
  await db
    .insert(storePaymentAccounts)
    .values({ storeId, providerUserId: token.userId, accountLabel: me.label, pixEnabled: true, cardEnabled: true, connectedAt: now, ...columns })
    .onConflictDoUpdate({
      target: storePaymentAccounts.storeId,
      set: { providerUserId: token.userId, accountLabel: me.label, status: "active", connectedAt: now, updatedAt: sql`now()`, ...columns },
    });
  return (await getPaymentAccount(storeId))!;
}

export async function disconnectPaymentAccount(storeId: string): Promise<void> {
  await db.delete(storePaymentAccounts).where(eq(storePaymentAccounts.storeId, storeId));
}

export async function setPaymentAccountMethods(storeId: string, methods: { pix: boolean; card: boolean }): Promise<void> {
  const updated = await db
    .update(storePaymentAccounts)
    .set({ pixEnabled: methods.pix, cardEnabled: methods.card, updatedAt: sql`now()` })
    .where(eq(storePaymentAccounts.storeId, storeId))
    .returning({ storeId: storePaymentAccounts.storeId });
  if (updated.length === 0) throw new DomainError("NOT_FOUND");
}

export async function markNeedsReconnect(storeId: string): Promise<void> {
  await db
    .update(storePaymentAccounts)
    .set({ status: "needs_reconnect", updatedAt: sql`now()` })
    .where(eq(storePaymentAccounts.storeId, storeId));
}

/**
 * Token de acesso da loja, renovado quando perto de vencer. Conta ausente ou que precisa reconectar
 * lança PAYMENT_UNAVAILABLE; renovação recusada marca a conta para reconectar.
 */
export async function accessTokenFor(storeId: string, now: Date = new Date()): Promise<string> {
  const [row] = await db.select().from(storePaymentAccounts).where(eq(storePaymentAccounts.storeId, storeId)).limit(1);
  if (!row || row.status !== "active") throw new DomainError("PAYMENT_UNAVAILABLE", { reason: "account" });
  const key = tokenKey();
  if (row.tokenExpiresAt.getTime() - now.getTime() > REFRESH_BEFORE_MS) return decryptSecret(row.accessTokenEnc, key);

  try {
    const token = await mercadoPagoApi().refreshToken(decryptSecret(row.refreshTokenEnc, key));
    await db
      .update(storePaymentAccounts)
      .set({ ...tokenColumns(token, now), updatedAt: sql`now()` })
      .where(eq(storePaymentAccounts.storeId, storeId));
    return token.accessToken;
  } catch (error) {
    if (error instanceof MercadoPagoError && error.kind !== "unavailable") {
      await markNeedsReconnect(storeId);
      throw new DomainError("PAYMENT_UNAVAILABLE", { reason: "account" });
    }
    // Mercado Pago fora do ar: o token atual ainda vale por alguns dias.
    if (row.tokenExpiresAt > now) return decryptSecret(row.accessTokenEnc, key);
    throw new DomainError("PAYMENT_UNAVAILABLE", { reason: "provider" });
  }
}
