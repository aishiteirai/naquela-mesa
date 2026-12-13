import { randomUUID } from "node:crypto";
import { and, desc, eq, lt, sql } from "drizzle-orm";
import {
  accessTokenFor,
  attemptOutcome,
  getOnlinePaymentOptions,
  markNeedsReconnect,
  mercadoPagoApi,
  MercadoPagoError,
  paymentsEnabled,
  rejectionMessage,
  type AttemptOutcome,
  type ProviderPayment,
} from "@/modules/payments";
import { getStoreById } from "@/modules/stores";
import { db } from "@/shared/db/client";
import { DomainError } from "@/shared/errors";
import { appUrl } from "@/shared/env";
import { orderPayments, orders, orderStatusEvents } from "./schema";

/** Validade do pagamento online (D5): Pix e novas tentativas de cartão. */
export const PAYMENT_WINDOW_MS = 15 * 60 * 1000;
/** Intervalo mínimo entre consultas ao Mercado Pago para a mesma tentativa (a tela do pedido recarrega a cada 3 s). */
const SYNC_INTERVAL_MS = 10 * 1000;
const EXPIRED_REASON = "Pagamento online não concluído a tempo";

export function paymentDueAt(now: Date): Date {
  return new Date(now.getTime() + PAYMENT_WINDOW_MS);
}

type Attempt = typeof orderPayments.$inferSelect;

type PayableOrder = {
  id: string;
  storeId: string;
  storeName: string;
  number: number;
  totalCents: number;
  paymentMethod: string;
  paymentStatus: string;
  paymentDueAt: Date | null;
  payerEmail: string | null;
};

export type CardData = {
  token: string;
  paymentMethodId: string;
  issuerId: string | null;
  installments: number;
  email: string;
  identification: { type: string; number: string } | null;
  attemptKey: string;
};

export type PixView = { qrCode: string; qrCodeBase64: string | null; expiresAt: string; amountCents: number };

export type CardResult = { outcome: "approved" | "waiting" } | { outcome: "failed"; message: string };

export type OrderPaymentView = {
  status: "not_required" | "pending" | "approved" | "expired" | "refunded";
  method: "pix" | "card" | null;
  pix: PixView | null;
  cardLastFour: string | null;
  lastFailure: string | null;
  dueAt: string | null;
  /** Cartão em análise no Mercado Pago: nada a fazer além de esperar. */
  inReview: boolean;
  /** Chave pública para o Brick de cartão (só enquanto o cartão pode ser tentado). */
  publicKey: string | null;
  canSwitchToPix: boolean;
};

function notificationUrl(): string | null {
  const url = new URL("/api/pagamentos/mercadopago/webhook", appUrl());
  // O Mercado Pago só notifica endereços públicos com HTTPS; no desenvolvimento a consulta da tela basta.
  return url.protocol === "https:" ? url.toString() : null;
}

function description(order: PayableOrder): string {
  return `Pedido #${String(order.number).padStart(4, "0")} - ${order.storeName}`.slice(0, 120);
}

async function loadPayableOrder(orderId: string): Promise<PayableOrder> {
  const [row] = await db
    .select({
      id: orders.id,
      storeId: orders.storeId,
      number: orders.number,
      totalCents: orders.totalCents,
      paymentMethod: orders.paymentMethod,
      paymentStatus: orders.paymentStatus,
      paymentDueAt: orders.paymentDueAt,
      payerEmail: orders.payerEmail,
    })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!row) throw new DomainError("NOT_FOUND");
  const store = await getStoreById(row.storeId);
  return { ...row, storeName: store?.name ?? "Naquela Mesa" };
}

function assertOpenForPayment(order: PayableOrder, now: Date): void {
  if (order.paymentStatus !== "pending") throw new DomainError("INVALID_TRANSITION", { reason: "payment_not_pending", paymentStatus: order.paymentStatus });
  if (order.paymentDueAt && order.paymentDueAt <= now) throw new DomainError("INVALID_TRANSITION", { reason: "payment_expired" });
}

/** Erro do Mercado Pago vira erro de domínio; credencial recusada marca a loja para reconectar. */
async function providerCall<T>(storeId: string, run: (token: string) => Promise<T>): Promise<T> {
  const token = await accessTokenFor(storeId);
  try {
    return await run(token);
  } catch (error) {
    if (!(error instanceof MercadoPagoError)) throw error;
    if (error.kind === "unauthorized") {
      await markNeedsReconnect(storeId);
      throw new DomainError("PAYMENT_UNAVAILABLE", { reason: "account" });
    }
    if (error.kind === "rejected") throw new DomainError("PAYMENT_FAILED", { message: "O Mercado Pago recusou o pagamento. Confira os dados ou escolha outra forma." }, error.message);
    throw new DomainError("PAYMENT_UNAVAILABLE", { reason: "provider" }, error.message);
  }
}

async function insertAttempt(orderId: string, method: "pix" | "card", payment: ProviderPayment, idempotencyKey: string, now: Date): Promise<Attempt> {
  const [row] = await db
    .insert(orderPayments)
    .values({
      orderId,
      providerPaymentId: payment.id,
      method,
      status: payment.status,
      statusDetail: payment.statusDetail,
      amountCents: payment.amountCents,
      cardLastFour: payment.cardLastFour,
      pixQrCode: payment.pixQrCode,
      pixQrCodeBase64: payment.pixQrCodeBase64,
      expiresAt: payment.expiresAt,
      idempotencyKey,
      syncedAt: now,
    })
    .onConflictDoNothing({ target: orderPayments.providerPaymentId })
    .returning();
  if (row) return row;
  // Mesma tentativa já gravada (requisição repetida com a mesma chave de idempotência).
  const [existing] = await db.select().from(orderPayments).where(eq(orderPayments.providerPaymentId, payment.id)).limit(1);
  return existing!;
}

function pixView(attempt: Attempt): PixView | null {
  if (attempt.method !== "pix" || !attempt.pixQrCode || !attempt.expiresAt) return null;
  return { qrCode: attempt.pixQrCode, qrCodeBase64: attempt.pixQrCodeBase64, expiresAt: attempt.expiresAt.toISOString(), amountCents: attempt.amountCents };
}

/** Gera o Pix do pedido (ou devolve o Pix ainda válido já gerado). */
export async function startPixPayment(orderId: string, now: Date = new Date()): Promise<PixView> {
  const order = await loadPayableOrder(orderId);
  assertOpenForPayment(order, now);
  if (order.paymentMethod !== "pix_online") throw new DomainError("INVALID_TRANSITION", { reason: "not_pix" });
  const email = order.payerEmail;
  if (!email) throw new DomainError("VALIDATION", { issues: [{ path: "payment.email", message: "informe seu e-mail" }] });

  const [current] = await db
    .select()
    .from(orderPayments)
    .where(and(eq(orderPayments.orderId, orderId), eq(orderPayments.method, "pix")))
    .orderBy(desc(orderPayments.createdAt))
    .limit(1);
  if (current && attemptOutcome(current.status) === "waiting" && current.expiresAt && current.expiresAt > now) return pixView(current)!;

  const expiresAt = order.paymentDueAt ?? paymentDueAt(now);
  const idempotencyKey = randomUUID();
  const payment = await providerCall(order.storeId, (token) =>
    mercadoPagoApi().createPayment(
      token,
      { kind: "pix", amountCents: order.totalCents, description: description(order), payer: { email }, externalReference: order.id, notificationUrl: notificationUrl(), expiresAt },
      idempotencyKey,
    ),
  );
  const attempt = await insertAttempt(order.id, "pix", { ...payment, expiresAt: payment.expiresAt ?? expiresAt }, idempotencyKey, now);
  const view = pixView(attempt);
  if (!view) throw new DomainError("PAYMENT_UNAVAILABLE", { reason: "provider" }, "Pix sem QR Code na resposta do Mercado Pago");
  return view;
}

/** Cliente desiste do cartão e paga com Pix (se a loja aceitar Pix online). Devolve o Pix gerado. */
export async function switchToPix(orderId: string, now: Date = new Date()): Promise<PixView> {
  const order = await loadPayableOrder(orderId);
  assertOpenForPayment(order, now);
  if (order.paymentMethod === "card_online") {
    const store = await getStoreById(order.storeId);
    const online = store ? await getOnlinePaymentOptions(store) : null;
    if (!online?.pix) throw new DomainError("PAYMENT_DISABLED", { method: "pix_online" });
    const attempts = await db.select({ status: orderPayments.status }).from(orderPayments).where(eq(orderPayments.orderId, orderId));
    if (attempts.some((attempt) => attemptOutcome(attempt.status) === "waiting")) throw new DomainError("INVALID_TRANSITION", { reason: "payment_in_review" });
    await db
      .update(orders)
      .set({ paymentMethod: "pix_online", updatedAt: sql`now()` })
      .where(and(eq(orders.id, orderId), eq(orders.paymentStatus, "pending")));
  }
  return startPixPayment(orderId, now);
}

/** Paga o pedido com o cartão tokenizado pelo Brick. Recusa não cancela o pedido: o cliente pode tentar de novo. */
export async function startCardPayment(orderId: string, card: CardData, now: Date = new Date()): Promise<CardResult> {
  const order = await loadPayableOrder(orderId);
  // Clique duplo: a mesma tentativa devolve o mesmo resultado.
  const [repeated] = await db.select().from(orderPayments).where(eq(orderPayments.idempotencyKey, card.attemptKey)).limit(1);
  if (repeated) return cardResult(repeated);
  assertOpenForPayment(order, now);
  if (order.paymentMethod !== "card_online") throw new DomainError("INVALID_TRANSITION", { reason: "not_card" });
  // Cartão em análise: outra tentativa poderia cobrar duas vezes.
  const attempts = await db.select({ status: orderPayments.status }).from(orderPayments).where(eq(orderPayments.orderId, orderId));
  if (attempts.some((attempt) => attemptOutcome(attempt.status) === "waiting")) throw new DomainError("INVALID_TRANSITION", { reason: "payment_in_review" });

  const payment = await providerCall(order.storeId, (token) =>
    mercadoPagoApi().createPayment(
      token,
      {
        kind: "card",
        amountCents: order.totalCents,
        description: description(order),
        payer: { email: order.payerEmail ?? card.email, ...(card.identification ? { identification: card.identification } : {}) },
        externalReference: order.id,
        notificationUrl: notificationUrl(),
        token: card.token,
        paymentMethodId: card.paymentMethodId,
        issuerId: card.issuerId,
        installments: card.installments,
      },
      card.attemptKey,
    ),
  );
  const attempt = await insertAttempt(order.id, "card", payment, card.attemptKey, now);
  await applyAttempt(attempt, now);
  return cardResult(attempt);
}

function cardResult(attempt: Attempt): CardResult {
  const outcome = attemptOutcome(attempt.status);
  if (outcome === "approved") return { outcome: "approved" };
  if (outcome === "waiting") return { outcome: "waiting" };
  return { outcome: "failed", message: rejectionMessage(attempt.statusDetail) };
}

/** Leva o resultado da tentativa ao pedido. Idempotente: webhook, tela e expiração podem chamar juntos. */
async function applyAttempt(attempt: Attempt, now: Date): Promise<void> {
  const outcome: AttemptOutcome = attemptOutcome(attempt.status);
  if (outcome !== "approved") return;

  const late = await db.transaction(async (tx) => {
    const [order] = await tx
      .select({ paymentStatus: orders.paymentStatus })
      .from(orders)
      .where(eq(orders.id, attempt.orderId))
      .for("update")
      .limit(1);
    if (!order) return false;
    if (order.paymentStatus === "pending") {
      await tx
        .update(orders)
        .set({ paymentStatus: "approved", paidAt: now, updatedAt: sql`now()` })
        .where(eq(orders.id, attempt.orderId));
      return false;
    }
    // Pagou depois de o pedido vencer: o dinheiro volta ao cliente.
    return order.paymentStatus === "expired";
  });
  if (late) await refundAttempt(attempt);
}

async function syncAttempt(attempt: Attempt, storeId: string, now: Date): Promise<Attempt> {
  const payment = await providerCall(storeId, (token) => mercadoPagoApi().getPayment(token, attempt.providerPaymentId));
  const [updated] = await db
    .update(orderPayments)
    .set({
      status: payment.status,
      statusDetail: payment.statusDetail,
      cardLastFour: payment.cardLastFour ?? attempt.cardLastFour,
      syncedAt: now,
      updatedAt: sql`now()`,
    })
    .where(eq(orderPayments.id, attempt.id))
    .returning();
  await applyAttempt(updated!, now);
  return updated!;
}

/** Consulta o Mercado Pago para as tentativas em espera do pedido (no máximo a cada 10 s por tentativa). */
export async function syncOrderPayment(orderId: string, now: Date = new Date(), options: { force?: boolean } = {}): Promise<void> {
  const [order] = await db.select({ storeId: orders.storeId, paymentStatus: orders.paymentStatus }).from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order || (order.paymentStatus !== "pending" && order.paymentStatus !== "expired")) return;
  const attempts = await db.select().from(orderPayments).where(eq(orderPayments.orderId, orderId));
  for (const attempt of attempts) {
    if (attemptOutcome(attempt.status) !== "waiting") continue;
    if (!options.force && now.getTime() - attempt.syncedAt.getTime() < SYNC_INTERVAL_MS) continue;
    try {
      await syncAttempt(attempt, order.storeId, now);
    } catch (error) {
      // Mercado Pago fora do ar não derruba a tela do pedido: tenta na próxima.
      if (!(error instanceof DomainError && error.code === "PAYMENT_UNAVAILABLE")) throw error;
    }
  }
}

/** Notificação do Mercado Pago: só dispara a consulta; o corpo nunca é confiado. */
export async function handlePaymentNotification(providerPaymentId: string, now: Date = new Date()): Promise<boolean> {
  const [attempt] = await db.select().from(orderPayments).where(eq(orderPayments.providerPaymentId, providerPaymentId)).limit(1);
  if (!attempt) return false;
  const [order] = await db.select({ storeId: orders.storeId }).from(orders).where(eq(orders.id, attempt.orderId)).limit(1);
  if (!order) return false;
  await syncAttempt(attempt, order.storeId, now);
  return true;
}

async function refundAttempt(attempt: Attempt): Promise<void> {
  const [order] = await db.select({ storeId: orders.storeId }).from(orders).where(eq(orders.id, attempt.orderId)).limit(1);
  if (!order) return;
  try {
    // A chave de idempotência é a própria tentativa: repetir o estorno não estorna duas vezes.
    await providerCall(order.storeId, (token) => mercadoPagoApi().refundPayment(token, attempt.providerPaymentId, attempt.id));
  } catch (error) {
    if (error instanceof DomainError) throw new DomainError("REFUND_FAILED", { cause: error.code }, error.message);
    throw error;
  }
  await db.update(orderPayments).set({ status: "refunded", updatedAt: sql`now()` }).where(eq(orderPayments.id, attempt.id));
  // Pedido vencido continua vencido (a loja nunca o viu); só o pedido pago passa a estornado.
  await db
    .update(orders)
    .set({ paymentStatus: "refunded", updatedAt: sql`now()` })
    .where(and(eq(orders.id, attempt.orderId), eq(orders.paymentStatus, "approved")));
}

/** Estorno total do pedido pago online (D7). Sem pagamento aprovado, não faz nada. Falha lança REFUND_FAILED. */
export async function refundOrderPayment(orderId: string): Promise<void> {
  const [attempt] = await db
    .select()
    .from(orderPayments)
    .where(and(eq(orderPayments.orderId, orderId), eq(orderPayments.status, "approved")))
    .limit(1);
  if (attempt) await refundAttempt(attempt);
}

/**
 * Cancela pedidos cujo pagamento online venceu. Antes, uma última consulta ao Mercado Pago:
 * o Pix pode ter caído no último segundo. Filtra por loja ou pedido; processa poucos por vez.
 */
export async function expireOverdue(filter: { storeId?: string; orderId?: string }, now: Date = new Date()): Promise<number> {
  const conditions = [eq(orders.paymentStatus, "pending"), lt(orders.paymentDueAt, now)];
  if (filter.storeId) conditions.push(eq(orders.storeId, filter.storeId));
  if (filter.orderId) conditions.push(eq(orders.id, filter.orderId));
  const overdue = await db.select({ id: orders.id }).from(orders).where(and(...conditions)).limit(20);
  if (overdue.length === 0) return 0;

  let expired = 0;
  for (const { id } of overdue) {
    await syncOrderPayment(id, now, { force: true });
    const done = await db.transaction(async (tx) => {
      const updated = await tx
        .update(orders)
        .set({ paymentStatus: "expired", status: "cancelled", cancelReason: EXPIRED_REASON, updatedAt: sql`now()` })
        .where(and(eq(orders.id, id), eq(orders.paymentStatus, "pending")))
        .returning({ id: orders.id });
      if (updated.length === 0) return false;
      await tx.insert(orderStatusEvents).values({ orderId: id, status: "cancelled" });
      return true;
    });
    if (done) expired += 1;
  }
  return expired;
}

/**
 * Arrumação preguiçosa chamada pelo painel (consulta de versão da fila): vence os atrasados e consulta
 * os pendentes recentes, para o pedido aparecer mesmo sem webhook e com o cliente fora da tela.
 */
export async function reconcileStorePayments(storeId: string, now: Date = new Date()): Promise<void> {
  if (!paymentsEnabled()) return;
  await expireOverdue({ storeId }, now);
  const pending = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.storeId, storeId), eq(orders.paymentStatus, "pending")))
    .orderBy(desc(orders.createdAt))
    .limit(10);
  for (const { id } of pending) await syncOrderPayment(id, now);

  // Estorno de pagamento atrasado que falhou antes: tenta de novo.
  const unrefunded = await db
    .select({ attempt: orderPayments })
    .from(orderPayments)
    .innerJoin(orders, eq(orders.id, orderPayments.orderId))
    .where(and(eq(orders.storeId, storeId), eq(orders.paymentStatus, "expired"), eq(orderPayments.status, "approved")))
    .limit(5);
  for (const { attempt } of unrefunded) {
    try {
      await refundAttempt(attempt);
    } catch (error) {
      if (!(error instanceof DomainError && error.code === "REFUND_FAILED")) throw error;
    }
  }
}

/** Situação do pagamento para a tela de acompanhamento do cliente. */
export async function getOrderPaymentView(orderId: string): Promise<OrderPaymentView> {
  const [order] = await db
    .select({ storeId: orders.storeId, paymentStatus: orders.paymentStatus, paymentMethod: orders.paymentMethod, paymentDueAt: orders.paymentDueAt })
    .from(orders)
    .where(eq(orders.id, orderId))
    .limit(1);
  if (!order) throw new DomainError("NOT_FOUND");
  const method = order.paymentMethod === "pix_online" ? "pix" : order.paymentMethod === "card_online" ? "card" : null;
  const base: OrderPaymentView = {
    status: order.paymentStatus,
    method,
    pix: null,
    cardLastFour: null,
    lastFailure: null,
    dueAt: order.paymentDueAt?.toISOString() ?? null,
    inReview: false,
    publicKey: null,
    canSwitchToPix: false,
  };
  if (!method) return base;

  const attempts = await db.select().from(orderPayments).where(eq(orderPayments.orderId, orderId)).orderBy(desc(orderPayments.createdAt));
  const latest = attempts[0];
  const paid = attempts.find((attempt) => attempt.status === "approved" || attempt.status === "refunded");
  const inReview = order.paymentStatus === "pending" && method === "card" && attempts.some((attempt) => attemptOutcome(attempt.status) === "waiting");
  const view: OrderPaymentView = {
    ...base,
    pix: order.paymentStatus === "pending" && latest ? pixView(latest) : null,
    cardLastFour: (paid ?? latest)?.cardLastFour ?? null,
    lastFailure: latest && attemptOutcome(latest.status) === "failed" && latest.method === "card" ? rejectionMessage(latest.statusDetail) : null,
    inReview,
  };
  if (order.paymentStatus !== "pending" || method !== "card" || inReview) return view;
  const store = await getStoreById(order.storeId);
  const online = store ? await getOnlinePaymentOptions(store) : null;
  return { ...view, publicKey: online?.card ? online.publicKey : null, canSwitchToPix: online?.pix ?? false };
}
