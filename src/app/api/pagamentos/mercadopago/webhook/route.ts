import { NextResponse, type NextRequest } from "next/server";
import { handlePaymentNotification } from "@/modules/orders";
import { paymentsEnabled, verifyWebhookSignature } from "@/modules/payments";
import { getEnv } from "@/shared/env";
import { isDomainError } from "@/shared/errors";
import { clientIp, enforceRateLimit, RATE_LIMITS } from "@/shared/rate-limit";

const NO_STORE = { "Cache-Control": "no-store" };

function reply(status: number) {
  return new NextResponse(null, { status, headers: NO_STORE });
}

async function notificationTarget(request: NextRequest): Promise<{ type: string | null; id: string | null }> {
  const query = request.nextUrl.searchParams;
  let body: { type?: unknown; data?: { id?: unknown } } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    // Corpo vazio ou inválido: o Mercado Pago também manda tudo na query.
  }
  const type = query.get("type") ?? (typeof body.type === "string" ? body.type : null);
  const rawId = query.get("data.id") ?? body.data?.id;
  const id = typeof rawId === "string" || typeof rawId === "number" ? String(rawId) : null;
  return { type, id };
}

/**
 * Notificação do Mercado Pago. O corpo nunca é confiado: só indica qual pagamento consultar na API.
 * Com MP_WEBHOOK_SECRET, a assinatura `x-signature` é obrigatória.
 */
export async function POST(request: NextRequest) {
  if (!paymentsEnabled()) return reply(404);
  try {
    await enforceRateLimit(RATE_LIMITS.paymentWebhookByIp, clientIp(request.headers));
  } catch (error) {
    if (isDomainError(error) && error.code === "RATE_LIMITED") return reply(429);
    throw error;
  }

  const { type, id } = await notificationTarget(request);
  if (type !== "payment" || !id || !/^\d{1,30}$/.test(id)) return reply(200);

  const secret = getEnv().MP_WEBHOOK_SECRET;
  if (secret) {
    const valid = verifyWebhookSignature({
      signatureHeader: request.headers.get("x-signature"),
      requestId: request.headers.get("x-request-id"),
      dataId: id,
      secret,
    });
    if (!valid) return reply(401);
  }

  try {
    await handlePaymentNotification(id);
  } catch (error) {
    // Mercado Pago fora do ar: 500 faz ele reenviar a notificação depois.
    if (isDomainError(error) && error.code === "PAYMENT_UNAVAILABLE") return reply(503);
    throw error;
  }
  return reply(200);
}
