import { createHmac, timingSafeEqual } from "node:crypto";

/** Tolerância para o `ts` do cabeçalho, contra reenvio de notificação antiga. */
const MAX_AGE_MS = 15 * 60 * 1000;

function parseSignature(header: string): { ts: string; v1: string } | null {
  const parts = Object.fromEntries(
    header.split(",").map((part) => {
      const [key, ...rest] = part.trim().split("=");
      return [key, rest.join("=")];
    }),
  );
  return parts.ts && parts.v1 ? { ts: parts.ts, v1: parts.v1 } : null;
}

/**
 * Valida o `x-signature` de uma notificação do Mercado Pago:
 * HMAC-SHA256 (segredo do webhook) de `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`.
 */
export function verifyWebhookSignature(input: {
  signatureHeader: string | null;
  requestId: string | null;
  dataId: string;
  secret: string;
  now?: number;
}): boolean {
  if (!input.signatureHeader) return false;
  const parsed = parseSignature(input.signatureHeader);
  if (!parsed) return false;

  // O Mercado Pago manda ts em segundos (algumas integrações antigas, em milissegundos).
  const tsNumber = Number(parsed.ts);
  if (!Number.isFinite(tsNumber)) return false;
  const tsMs = tsNumber < 1e12 ? tsNumber * 1000 : tsNumber;
  if (Math.abs((input.now ?? Date.now()) - tsMs) > MAX_AGE_MS) return false;

  // IDs alfanuméricos entram em minúsculas no manifesto.
  const dataId = /^[a-z0-9]+$/i.test(input.dataId) ? input.dataId.toLowerCase() : input.dataId;
  let manifest = `id:${dataId};`;
  if (input.requestId) manifest += `request-id:${input.requestId};`;
  manifest += `ts:${parsed.ts};`;

  const expected = createHmac("sha256", input.secret).update(manifest).digest("hex");
  const received = Buffer.from(parsed.v1, "hex");
  const wanted = Buffer.from(expected, "hex");
  return received.length === wanted.length && timingSafeEqual(received, wanted);
}
