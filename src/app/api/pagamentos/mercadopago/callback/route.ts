import * as Sentry from "@sentry/nextjs";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/modules/auth";
import { connectPaymentAccount, paymentsEnabled, verifyOAuthState } from "@/modules/payments";
import { getMembershipStoreId, getStoreById } from "@/modules/stores";
import { getEnv } from "@/shared/env";
import { mercadoPagoRedirectUri, settingsUrl } from "@/app/api/pagamentos/mercadopago/redirect";

/** Retorno do OAuth do Mercado Pago. O `state` assinado amarra a resposta à loja, ao usuário e à sessão. */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (!paymentsEnabled()) return NextResponse.redirect(settingsUrl("indisponivel"));
  if (params.get("error")) return NextResponse.redirect(settingsUrl("cancelado"));

  const state = verifyOAuthState(params.get("state") ?? "", getEnv().BETTER_AUTH_SECRET);
  const code = params.get("code");
  const user = await getCurrentUser();
  if (!state || !code || !user || user.id !== state.userId || user.sessionId !== state.sessionId || user.impersonatedBy) {
    return NextResponse.redirect(settingsUrl("erro"));
  }
  const store = (await getMembershipStoreId(user.id)) === state.storeId ? await getStoreById(state.storeId) : null;
  if (!store?.onlinePaymentsAllowed) return NextResponse.redirect(settingsUrl("indisponivel"));

  try {
    await connectPaymentAccount(store.id, code, mercadoPagoRedirectUri());
  } catch (error) {
    Sentry.captureException(error);
    return NextResponse.redirect(settingsUrl("erro"));
  }
  return NextResponse.redirect(settingsUrl("conectado"));
}
