import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret } from "./crypto";

const key = Buffer.alloc(32, 1).toString("base64");

describe("cifra de tokens", () => {
  it("cifra e decifra; o texto cifrado não contém o segredo e muda a cada vez", () => {
    const sealed = encryptSecret("APP_USR-segredo", key);
    expect(sealed).not.toContain("segredo");
    expect(sealed).not.toBe(encryptSecret("APP_USR-segredo", key));
    expect(decryptSecret(sealed, key)).toBe("APP_USR-segredo");
  });

  it("recusa chave errada e texto adulterado", () => {
    const sealed = encryptSecret("token", key);
    expect(() => decryptSecret(sealed, Buffer.alloc(32, 2).toString("base64"))).toThrow();
    const parts = sealed.split(".");
    parts[3] = Buffer.from("outro").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
    expect(() => decryptSecret("lixo", key)).toThrow(/formato/);
  });

  it("exige chave de 32 bytes", () => {
    expect(() => encryptSecret("x", Buffer.alloc(16).toString("base64"))).toThrow(/32 bytes/);
  });
});
