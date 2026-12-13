import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyWebhookSignature } from "./webhook";

const secret = "segredo-do-webhook";
const now = 1_765_000_000_000;
const ts = String(Math.floor(now / 1000));

function sign(manifest: string): string {
  return createHmac("sha256", secret).update(manifest).digest("hex");
}

describe("assinatura do webhook", () => {
  it("aceita assinatura válida", () => {
    const v1 = sign(`id:123;request-id:req-1;ts:${ts};`);
    expect(verifyWebhookSignature({ signatureHeader: `ts=${ts},v1=${v1}`, requestId: "req-1", dataId: "123", secret, now })).toBe(true);
  });

  it("usa o id em minúsculas e funciona sem request-id", () => {
    const v1 = sign(`id:abc123;ts:${ts};`);
    expect(verifyWebhookSignature({ signatureHeader: `ts=${ts}, v1=${v1}`, requestId: null, dataId: "ABC123", secret, now })).toBe(true);
  });

  it("recusa assinatura errada, ausente, de outro id ou antiga", () => {
    const v1 = sign(`id:123;request-id:req-1;ts:${ts};`);
    const base = { requestId: "req-1", dataId: "123", secret, now };
    expect(verifyWebhookSignature({ ...base, signatureHeader: null })).toBe(false);
    expect(verifyWebhookSignature({ ...base, signatureHeader: "lixo" })).toBe(false);
    expect(verifyWebhookSignature({ ...base, signatureHeader: `ts=${ts},v1=${"0".repeat(64)}` })).toBe(false);
    expect(verifyWebhookSignature({ ...base, dataId: "999", signatureHeader: `ts=${ts},v1=${v1}` })).toBe(false);
    expect(verifyWebhookSignature({ ...base, now: now + 60 * 60 * 1000, signatureHeader: `ts=${ts},v1=${v1}` })).toBe(false);
  });
});
