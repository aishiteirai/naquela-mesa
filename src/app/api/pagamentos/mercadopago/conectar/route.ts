import { NextResponse } from "next/server";
import { authorizationUrl, paymentsEnabled, signOAuthState } from "@/modules/payments";
import { getEnv } from "@/shared/env";
import { isDomainError } from "@/shared/errors";
import { enforceRateLimit, RATE_LIMITS } from "@/shared/rate-limit";
import { requireStoreAccess } from "@/app/painel/_lib/access";
import { mercadoPagoRedirectUri, settingsUrl } from "@/app/api/pagamentos/mercadopago/redirect";

/** Começa o OAuth: o dono da loja autoriza o Naquela Mesa a cobrar em nome da conta Mercado Pago dele. */
export async function GET() {
  const { user, store } = await requireStoreAccess();
  // Suporte do super admin entrando como a loja não conecta conta de recebimento de ninguém.
  if (!paymentsEnabled() || !store.onlinePaymentsAllowed || user.impersonatedBy) return NextResponse.redirect(settingsUrl("indisponivel"));
  try {
    await enforceRateLimit(RATE_LIMITS.paymentConnectByUser, user.id);
  } catch (error) {
    if (isDomainError(error) && error.code === "RATE_LIMITED") return NextResponse.redirect(settingsUrl("erro"));
    throw error;
  }

  const env = getEnv();
  const state = signOAuthState({ storeId: store.id, userId: user.id, sessionId: user.sessionId }, env.BETTER_AUTH_SECRET);
  const url = authorizationUrl({ clientId: env.MP_CLIENT_ID!, redirectUri: mercadoPagoRedirectUri(), state, authBase: env.MP_AUTH_BASE_URL });
  return NextResponse.redirect(url, { headers: { "Cache-Control": "no-store" } });
}
