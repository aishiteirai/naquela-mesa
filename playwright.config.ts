import { defineConfig, devices } from "@playwright/test";

const isCI = Boolean(process.env.CI);
const port = process.env.PORT ?? "3000";
const FAKE_MP_PORT = "4010";
// Pagamento online contra o Mercado Pago falso (e2e/fake-mercadopago.mjs). Chave fixa só de teste.
const PAYMENTS_ENV = {
  PAYMENTS_ENABLED: "1",
  MP_CLIENT_ID: "e2e-client",
  MP_CLIENT_SECRET: "e2e-secret",
  PAYMENT_TOKEN_KEY: Buffer.alloc(32, 7).toString("base64"),
  MP_API_BASE_URL: `http://localhost:${FAKE_MP_PORT}`,
  MP_AUTH_BASE_URL: `http://localhost:${FAKE_MP_PORT}`,
};

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: isCI ? 1 : 0,
  reporter: isCI ? "github" : "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "publico", testMatch: ["**/auth.spec.ts", "**/menu.spec.ts", "**/health.spec.ts"], use: { ...devices["Desktop Chrome"] } },
    // Os projetos abaixo alteram a Pizzaria Demo: rodam depois do "publico", sem retry (estado já mudou).
    { name: "pedido", testMatch: ["**/pedido*.spec.ts"], dependencies: ["publico"], retries: 0, use: { ...devices["Desktop Chrome"] } },
    { name: "painel", testMatch: ["**/painel*.spec.ts"], dependencies: ["pedido"], retries: 0, use: { ...devices["Desktop Chrome"] } },
    { name: "admin", testMatch: ["**/admin.spec.ts"], dependencies: ["painel"], retries: 0, use: { ...devices["Desktop Chrome"] } },
    // Libera o pagamento online da Pizzaria Demo: roda por último para não mudar o checkout dos outros.
    { name: "pagamento", testMatch: ["**/pagamento.spec.ts"], dependencies: ["admin"], retries: 0, use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: [
    {
      command: "node e2e/fake-mercadopago.mjs",
      url: `http://localhost:${FAKE_MP_PORT}/health`,
      env: { FAKE_MP_PORT },
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      command: isCI ? "npm run start" : "npm run dev",
      url: `http://localhost:${port}`,
      env: Object.fromEntries(
        Object.entries({ ...process.env, ...PAYMENTS_ENV, E2E_DISABLE_RATE_LIMIT: "1" }).filter(
          (entry): entry is [string, string] => entry[1] !== undefined,
        ),
      ),
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
  ],
});
