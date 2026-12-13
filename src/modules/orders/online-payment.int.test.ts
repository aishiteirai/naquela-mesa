import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { ensureUser } from "@/modules/auth";
import { getMenu, importCatalog } from "@/modules/catalog";
import {
  connectPaymentAccount,
  createFakeMercadoPago,
  disconnectPaymentAccount,
  getOnlinePaymentOptions,
  getPaymentAccount,
  markNeedsReconnect,
  setMercadoPagoApiForTests,
  setPaymentAccountMethods,
} from "@/modules/payments";
import { createStore, deleteStoreBySlug, getStoreBySlug, setManualStatus, setOnlinePaymentsAllowed } from "@/modules/stores";
import { db, pool } from "@/shared/db/client";
import { getStoreMetrics } from "./metrics";
import { getQueueVersion, listQueue, transitionOrder } from "./queue";
import { orders } from "./schema";
import { createOrder, quoteOrder } from "./service";
import {
  expireOverdue,
  getOrderPaymentView,
  handlePaymentNotification,
  PAYMENT_WINDOW_MS,
  reconcileStorePayments,
  startCardPayment,
  startPixPayment,
  switchToPix,
  syncOrderPayment,
} from "./online-payment";

const SLUG = "pagamento-teste";
const REDIRECT = "http://localhost:3000/api/pagamentos/mercadopago/callback";

let fake: ReturnType<typeof createFakeMercadoPago>;

async function setupStore({ allowed = true, connected = true } = {}) {
  const { id: storeId } = await createStore({
    slug: SLUG,
    name: "Pagamento Teste",
    whatsappPhone: "+5511999990000",
    rules: { minOrderCents: 0, deliveryFee: { strategy: "fixed", fixedCents: 500 } },
    paymentMethods: { cash: true, cardOnDelivery: true, pixKey: null },
  });
  await setManualStatus(storeId, "force_open");
  await importCatalog(storeId, { optionGroups: [], categories: [{ name: "Bebidas", products: [{ name: "Suco", priceCents: 1500 }] }] });
  const menu = await getMenu(storeId);
  const productId = menu.categories[0]!.products[0]!.id;
  if (allowed) await setOnlinePaymentsAllowed(storeId, true);
  if (connected) await connectPaymentAccount(storeId, "codigo-valido", REDIRECT);
  return { storeId, productId };
}

function checkout(productId: string, method: string, overrides: Record<string, unknown> = {}) {
  return {
    idempotencyKey: randomUUID(),
    items: [{ kind: "simple", productId, optionIds: [], quantity: 1, notes: null }],
    fulfillment: "delivery",
    customer: { name: "Ana Souza", phone: "(11) 97777-6666" },
    address: { street: "Rua B", number: "20", complement: null, neighborhood: "Centro", city: null, zipCode: null, reference: null },
    tableLabel: null,
    payment: { method, changeForCents: null, email: "ana@exemplo.com" },
    notes: null,
    expectedTotalCents: 2000,
    ...overrides,
  };
}

function card(token: string, attemptKey = randomUUID()) {
  return { token, paymentMethodId: "visa", issuerId: "25", installments: 1, email: "ana@exemplo.com", identification: null, attemptKey };
}

async function orderRow(orderId: string) {
  const [row] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  return row!;
}

describe("pagamento online", () => {
  beforeEach(async () => {
    await deleteStoreBySlug(SLUG);
    fake = createFakeMercadoPago();
    setMercadoPagoApiForTests(fake.api);
  });

  afterEach(() => setMercadoPagoApiForTests(null));

  afterAll(async () => {
    await pool.end();
  });

  it("conecta a conta com tokens cifrados e reconectar mantém as escolhas", async () => {
    const { storeId } = await setupStore();
    const { rows } = await db.execute<Record<string, unknown>>(sql`select * from store_payment_accounts where store_id = ${storeId}`);
    expect(rows[0]).toMatchObject({ provider_user_id: "777", public_key: "APP_USR-public", status: "active", pix_enabled: true, card_enabled: true });
    expect(rows[0]!.access_token_enc).not.toContain("APP_USR-access");
    expect(rows[0]!.refresh_token_enc).not.toContain("TG-refresh");

    await setPaymentAccountMethods(storeId, { pix: true, card: false });
    await markNeedsReconnect(storeId);
    await connectPaymentAccount(storeId, "codigo-valido", REDIRECT);
    await expect(getPaymentAccount(storeId)).resolves.toMatchObject({ status: "active", pixEnabled: true, cardEnabled: false });

    await disconnectPaymentAccount(storeId);
    await expect(getPaymentAccount(storeId)).resolves.toBeNull();
  });

  it("só oferece online com a loja liberada pelo super admin e conta ativa", async () => {
    const { storeId, productId } = await setupStore({ allowed: false });
    const store = (await getStoreBySlug(SLUG))!;
    await expect(getOnlinePaymentOptions(store)).resolves.toEqual({ pix: false, card: false, publicKey: null });
    await expect(quoteOrder(SLUG, checkout(productId, "pix_online"))).rejects.toMatchObject({ code: "PAYMENT_DISABLED" });

    await setOnlinePaymentsAllowed(storeId, true);
    await expect(getOnlinePaymentOptions({ ...store, onlinePaymentsAllowed: true })).resolves.toEqual({ pix: true, card: true, publicKey: "APP_USR-public" });
    await expect(quoteOrder(SLUG, checkout(productId, "pix_online"))).resolves.toMatchObject({ totalCents: 2000 });

    await markNeedsReconnect(storeId);
    await expect(quoteOrder(SLUG, checkout(productId, "card_online"))).rejects.toMatchObject({ code: "PAYMENT_DISABLED" });
  });

  it("pedido Pix fica escondido da loja até o pagamento ser aprovado", async () => {
    const { storeId, productId } = await setupStore();
    const placed = await createOrder(SLUG, checkout(productId, "pix_online"));
    expect((await orderRow(placed.orderId)).paymentStatus).toBe("pending");

    const pix = await startPixPayment(placed.orderId);
    expect(pix).toMatchObject({ amountCents: 2000, qrCode: expect.stringContaining("pix-") });
    // Segunda abertura reaproveita o mesmo Pix.
    await expect(startPixPayment(placed.orderId)).resolves.toEqual(pix);
    expect(fake.calls.createPayment).toBe(1);

    expect(await listQueue(storeId)).toHaveLength(0);
    expect((await getQueueVersion(storeId)).total).toBe(0);

    fake.approve(fake.last()!.id);
    await expect(handlePaymentNotification(fake.last()!.id)).resolves.toBe(true);
    // Notificação repetida não muda nada.
    await handlePaymentNotification(fake.last()!.id);

    const row = await orderRow(placed.orderId);
    expect(row.paymentStatus).toBe("approved");
    expect(row.paidAt).toBeInstanceOf(Date);
    const queue = await listQueue(storeId);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ paymentStatus: "approved" });
    await expect(getOrderPaymentView(placed.orderId)).resolves.toMatchObject({ status: "approved", method: "pix", pix: null });
  });

  it("consulta respeita o intervalo mínimo e sincronizações simultâneas aprovam uma vez", async () => {
    const { productId } = await setupStore();
    const placed = await createOrder(SLUG, checkout(productId, "pix_online"));
    const now = new Date();
    await startPixPayment(placed.orderId, now);

    await syncOrderPayment(placed.orderId, new Date(now.getTime() + 2000));
    expect(fake.calls.getPayment).toBe(0);

    fake.approve(fake.last()!.id);
    const later = new Date(now.getTime() + 11_000);
    await Promise.all([syncOrderPayment(placed.orderId, later), syncOrderPayment(placed.orderId, later), handlePaymentNotification(fake.last()!.id, later)]);
    const row = await orderRow(placed.orderId);
    expect(row.paymentStatus).toBe("approved");
    expect(row.paidAt?.getTime()).toBe(later.getTime());
    expect(fake.calls.refund).toBe(0);
  });

  it("cartão recusado permite nova tentativa; clique duplo não cobra duas vezes", async () => {
    const { productId } = await setupStore();
    const placed = await createOrder(SLUG, checkout(productId, "card_online"));

    const refused = await startCardPayment(placed.orderId, card("refused"));
    expect(refused).toEqual({ outcome: "failed", message: expect.stringContaining("saldo") });
    expect((await orderRow(placed.orderId)).paymentStatus).toBe("pending");
    await expect(getOrderPaymentView(placed.orderId)).resolves.toMatchObject({ status: "pending", lastFailure: expect.any(String), publicKey: "APP_USR-public", canSwitchToPix: true, inReview: false });

    const key = randomUUID();
    await expect(startCardPayment(placed.orderId, card("approved", key))).resolves.toEqual({ outcome: "approved" });
    await expect(startCardPayment(placed.orderId, card("approved", key))).resolves.toEqual({ outcome: "approved" });
    expect(fake.calls.createPayment).toBe(2);
    await expect(getOrderPaymentView(placed.orderId)).resolves.toMatchObject({ status: "approved", cardLastFour: "4242", lastFailure: null });

    // Pago: novas tentativas são recusadas.
    await expect(startCardPayment(placed.orderId, card("approved"))).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("cartão em análise bloqueia nova tentativa; cliente troca cartão recusado por Pix", async () => {
    const { productId } = await setupStore();
    const reviewing = await createOrder(SLUG, checkout(productId, "card_online"));
    await expect(startCardPayment(reviewing.orderId, card("pending"))).resolves.toEqual({ outcome: "waiting" });
    await expect(startCardPayment(reviewing.orderId, card("approved"))).rejects.toMatchObject({ code: "INVALID_TRANSITION" });

    const refused = await createOrder(SLUG, checkout(productId, "card_online"));
    await startCardPayment(refused.orderId, card("refused"));
    const pix = await switchToPix(refused.orderId);
    expect(pix.amountCents).toBe(2000);
    expect(fake.last()!.body).toMatchObject({ kind: "pix", payer: { email: "ana@exemplo.com" } });
    expect((await orderRow(refused.orderId)).paymentMethod).toBe("pix_online");
    await expect(startCardPayment(refused.orderId, card("approved"))).rejects.toMatchObject({ code: "INVALID_TRANSITION" });
  });

  it("vence pedido não pago, mas consulta uma última vez antes", async () => {
    const { storeId, productId } = await setupStore();
    const now = new Date();
    const paidLast = await createOrder(SLUG, checkout(productId, "pix_online"), "web", now);
    const unpaid = await createOrder(SLUG, checkout(productId, "pix_online"), "web", now);
    await startPixPayment(paidLast.orderId, now);
    const paidLastId = fake.last()!.id;
    await startPixPayment(unpaid.orderId, now);
    fake.approve(paidLastId);

    const after = new Date(now.getTime() + PAYMENT_WINDOW_MS + 1000);
    await expect(expireOverdue({ storeId }, after)).resolves.toBe(1);
    expect((await orderRow(paidLast.orderId)).paymentStatus).toBe("approved");
    const expired = await orderRow(unpaid.orderId);
    expect(expired).toMatchObject({ paymentStatus: "expired", status: "cancelled", cancelReason: "Pagamento online não concluído a tempo" });
    await expect(startPixPayment(unpaid.orderId, after)).rejects.toMatchObject({ code: "INVALID_TRANSITION" });

    // Vencido não entra na fila nem nas métricas.
    expect((await listQueue(storeId, after)).map((order) => order.id)).toEqual([paidLast.orderId]);
    const metrics = await getStoreMetrics(storeId, { start: new Date(now.getTime() - 3_600_000), end: new Date(after.getTime() + 3_600_000) }, "America/Sao_Paulo");
    expect(JSON.stringify(metrics)).not.toContain(unpaid.orderId);
  });

  it("pagamento aprovado depois de vencer é estornado e o pedido segue vencido", async () => {
    const { storeId, productId } = await setupStore();
    const now = new Date();
    const placed = await createOrder(SLUG, checkout(productId, "pix_online"), "web", now);
    await startPixPayment(placed.orderId, now);
    await expireOverdue({ orderId: placed.orderId }, new Date(now.getTime() + PAYMENT_WINDOW_MS + 1000));

    fake.approve(fake.last()!.id);
    fake.state.failRefund = true;
    await expect(handlePaymentNotification(fake.last()!.id)).rejects.toMatchObject({ code: "REFUND_FAILED" });
    fake.state.failRefund = false;
    await reconcileStorePayments(storeId);
    await reconcileStorePayments(storeId);
    expect(fake.calls.refund).toBe(2);
    expect(fake.payments.get(fake.last()!.id)!.refunds).toBe(1);
    expect((await orderRow(placed.orderId)).paymentStatus).toBe("expired");
    expect(await listQueue(storeId)).toHaveLength(0);
  });

  it("cancelar pedido pago estorna antes; estorno falho mantém o pedido", async () => {
    const { storeId, productId } = await setupStore();
    const placed = await createOrder(SLUG, checkout(productId, "card_online"));
    await startCardPayment(placed.orderId, card("approved"));
    const user = await ensureUser({ email: "dono-pagamento@exemplo.com", password: "senha-forte-123", name: "Dono" });
    const actor = { userId: user.id, cancelReason: "cliente desistiu" };

    fake.state.failRefund = true;
    await expect(transitionOrder(storeId, placed.orderId, "cancelled", actor)).rejects.toMatchObject({ code: "REFUND_FAILED" });
    expect(await orderRow(placed.orderId)).toMatchObject({ status: "received", paymentStatus: "approved" });

    fake.state.failRefund = false;
    await transitionOrder(storeId, placed.orderId, "cancelled", actor);
    expect(await orderRow(placed.orderId)).toMatchObject({ status: "cancelled", paymentStatus: "refunded" });
    expect(fake.calls.refund).toBe(2);
  });

  it("credencial recusada pede reconexão e esconde o pagamento online", async () => {
    const { storeId, productId } = await setupStore();
    const placed = await createOrder(SLUG, checkout(productId, "pix_online"));
    fake.state.unauthorized = true;
    await expect(startPixPayment(placed.orderId)).rejects.toMatchObject({ code: "PAYMENT_UNAVAILABLE" });
    await expect(getPaymentAccount(storeId)).resolves.toMatchObject({ status: "needs_reconnect" });
  });

  it("renova o token perto do vencimento", async () => {
    const { storeId, productId } = await setupStore();
    await db.execute(sql`update store_payment_accounts set token_expires_at = now() + interval '1 day' where store_id = ${storeId}`);
    const placed = await createOrder(SLUG, checkout(productId, "pix_online"));
    await startPixPayment(placed.orderId);
    expect(fake.calls.refreshToken).toBe(1);
    const { rows } = await db.execute<{ token_expires_at: Date }>(sql`select token_expires_at from store_payment_accounts where store_id = ${storeId}`);
    expect(new Date(rows[0]!.token_expires_at).getTime()).toBeGreaterThan(Date.now() + 100 * 86_400_000);
  });
});
