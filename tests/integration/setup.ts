import { inject } from "vitest";

process.env.DATABASE_URL = inject("databaseUrl");
process.env.BETTER_AUTH_SECRET ??= "integration-test-secret-with-32-plus-chars";
process.env.BETTER_AUTH_URL ??= "http://localhost:3000";
// Pagamento online ligado na plataforma; cada teste ainda libera a loja e injeta um Mercado Pago falso.
process.env.PAYMENTS_ENABLED ??= "1";
process.env.MP_CLIENT_ID ??= "integration-client";
process.env.MP_CLIENT_SECRET ??= "integration-secret";
process.env.PAYMENT_TOKEN_KEY ??= Buffer.alloc(32, 9).toString("base64");
