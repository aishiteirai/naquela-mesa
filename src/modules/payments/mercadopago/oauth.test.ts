import { describe, expect, it } from "vitest";
import { authorizationUrl, signOAuthState, verifyOAuthState } from "./oauth";

const secret = "x".repeat(32);
const state = { storeId: "loja-1", userId: "user-1", sessionId: "sessao-1" };

describe("OAuth do Mercado Pago", () => {
  it("state assinado volta igual dentro da validade", () => {
    const token = signOAuthState(state, secret, 1_000);
    expect(verifyOAuthState(token, secret, 2_000)).toEqual(state);
  });

  it("recusa state vencido, adulterado ou com outro segredo", () => {
    const token = signOAuthState(state, secret, 1_000);
    expect(verifyOAuthState(token, secret, 1_000 + 11 * 60 * 1000)).toBeNull();
    expect(verifyOAuthState(token, "y".repeat(32), 2_000)).toBeNull();
    const [, signature] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...state, storeId: "outra", exp: 9e15 })).toString("base64url");
    expect(verifyOAuthState(`${forged}.${signature}`, secret, 2_000)).toBeNull();
    expect(verifyOAuthState("lixo", secret)).toBeNull();
  });

  it("monta a URL de autorização", () => {
    const url = new URL(authorizationUrl({ clientId: "123", redirectUri: "https://app.test/cb", state: "abc" }));
    expect(url.origin + url.pathname).toBe("https://auth.mercadopago.com/authorization");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: "123",
      response_type: "code",
      platform_id: "mp",
      state: "abc",
      redirect_uri: "https://app.test/cb",
    });
  });
});
