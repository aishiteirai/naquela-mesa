"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { getOrderTracking, startCardPayment, startPixPayment, switchToPix, type CardResult } from "@/modules/orders";
import { isDomainError } from "@/shared/errors";
import { clientIp, enforceRateLimit, RATE_LIMITS } from "@/shared/rate-limit";
import { toCheckoutError } from "@/app/[slug]/cart/messages";

export type PaymentActionResult = { ok: true; card?: CardResult } | { ok: false; message: string };

// Dados que o Card Payment Brick entrega no onSubmit; o número do cartão nunca passa por aqui (só o token).
const cardSchema = z.object({
  token: z.string().min(8).max(200),
  paymentMethodId: z.string().min(2).max(40),
  issuerId: z.string().max(40).nullable(),
  installments: z.number().int().min(1).max(1),
  email: z.email().max(200),
  identification: z.object({ type: z.string().max(10), number: z.string().max(20) }).nullable(),
  attemptKey: z.uuid(),
});

async function payableOrderId(slug: string, token: string): Promise<string | null> {
  const order = await getOrderTracking(token);
  if (!order || order.store.slug !== slug || order.paymentStatus !== "pending") return null;
  return order.orderId;
}

async function run(slug: string, token: string, work: (orderId: string) => Promise<PaymentActionResult>): Promise<PaymentActionResult> {
  try {
    await enforceRateLimit(RATE_LIMITS.paymentByIp, clientIp(await headers()));
    const orderId = await payableOrderId(slug, token);
    if (!orderId) return { ok: false, message: "Este pedido não está mais aguardando pagamento." };
    return await work(orderId);
  } catch (error) {
    if (isDomainError(error)) return { ok: false, message: toCheckoutError(error).message };
    throw error;
  }
}

export async function payWithCardAction(slug: string, token: string, card: unknown): Promise<PaymentActionResult> {
  const parsed = cardSchema.safeParse(card);
  if (!parsed.success) return { ok: false, message: "Confira os dados do cartão." };
  return run(slug, token, async (orderId) => ({ ok: true, card: await startCardPayment(orderId, parsed.data) }));
}

export async function generatePixAction(slug: string, token: string): Promise<PaymentActionResult> {
  return run(slug, token, async (orderId) => {
    await startPixPayment(orderId);
    return { ok: true };
  });
}

export async function switchToPixAction(slug: string, token: string): Promise<PaymentActionResult> {
  return run(slug, token, async (orderId) => {
    await switchToPix(orderId);
    return { ok: true };
  });
}
