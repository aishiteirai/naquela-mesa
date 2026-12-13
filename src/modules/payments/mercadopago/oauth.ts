import { createHmac, timingSafeEqual } from "node:crypto";

const DEFAULT_AUTH_BASE = "https://auth.mercadopago.com";
const STATE_TTL_MS = 10 * 60 * 1000;

export type OAuthState = { storeId: string; userId: string; sessionId: string };

function hmac(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(`mp-oauth:${payload}`).digest("base64url");
}

/** `state` do OAuth: liga o retorno do Mercado Pago à loja, ao usuário e à sessão que pediram a conexão. */
export function signOAuthState(state: OAuthState, secret: string, now: number = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ ...state, exp: now + STATE_TTL_MS })).toString("base64url");
  return `${payload}.${hmac(payload, secret)}`;
}

export function verifyOAuthState(token: string, secret: string, now: number = Date.now()): OAuthState | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = Buffer.from(hmac(payload, secret));
  const received = Buffer.from(signature);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<OAuthState & { exp: number }>;
    if (typeof data.exp !== "number" || data.exp < now) return null;
    if (typeof data.storeId !== "string" || typeof data.userId !== "string" || typeof data.sessionId !== "string") return null;
    return { storeId: data.storeId, userId: data.userId, sessionId: data.sessionId };
  } catch {
    return null;
  }
}

export function authorizationUrl(input: { clientId: string; redirectUri: string; state: string; authBase?: string }): string {
  const url = new URL("/authorization", input.authBase ?? DEFAULT_AUTH_BASE);
  url.searchParams.set("client_id", input.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("platform_id", "mp");
  url.searchParams.set("state", input.state);
  url.searchParams.set("redirect_uri", input.redirectUri);
  return url.toString();
}
