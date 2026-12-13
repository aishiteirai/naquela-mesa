import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = "v1";

function keyFrom(base64: string): Buffer {
  const key = Buffer.from(base64, "base64");
  if (key.length !== 32) throw new Error("PAYMENT_TOKEN_KEY precisa ter 32 bytes");
  return key;
}

/** Cifra um segredo (token OAuth) com AES-256-GCM. Formato: v1.<iv>.<tag>.<cifrado>, em base64url. */
export function encryptSecret(plain: string, keyBase64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(keyBase64), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptSecret(sealed: string, keyBase64: string): string {
  const [version, iv, tag, encrypted] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || encrypted === undefined) throw new Error("segredo cifrado em formato desconhecido");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(keyBase64), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted, "base64url")), decipher.final()]).toString("utf8");
}
