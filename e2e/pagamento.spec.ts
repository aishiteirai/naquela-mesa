import { expect, test, type Page } from "@playwright/test";
import { loginAsOwner, setStoreStatus } from "./helpers";

const ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "e2e-admin@naquelamesa.test";
const ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? "e2e-senha-123";
const FAKE_MP = "http://localhost:4010";

test.describe.configure({ mode: "serial" });

async function loginAsAdmin(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN_EMAIL);
  await page.getByLabel("Senha").fill(ADMIN_PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** Retirada de 3 Coca-Colas (acima do pedido mínimo), pagando pelo site com o método escolhido. Termina na tela do pedido. */
async function placeOnlineOrder(page: Page, method: "Pix pelo site" | "Cartão pelo site") {
  await page.goto("/pizzaria-demo");
  await page.getByRole("button", { name: "Adicionar Coca-Cola 2L" }).click();
  const dialog = page.getByRole("dialog", { name: "Coca-Cola 2L" });
  await dialog.getByRole("button", { name: "Aumentar quantidade" }).click();
  await dialog.getByRole("button", { name: "Aumentar quantidade" }).click();
  await dialog.getByRole("button", { name: /^Adicionar ·/ }).click();
  await page.getByRole("link", { name: "Ver sacola" }).click();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("radio", { name: "Retirada no balcão" }).check();
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByLabel("Seu nome").fill("Paula Pagante");
  await page.getByLabel("WhatsApp (com DDD)").fill("(11) 96666-5555");
  await page.getByRole("button", { name: "Continuar" }).click();
  await page.getByRole("radio", { name: method }).check();
  await page.getByLabel("E-mail para o comprovante").fill("paula@exemplo.com");
  await expect(page.getByTestId("quote-total")).toBeVisible();
  await page.getByRole("button", { name: method === "Pix pelo site" ? /^Gerar Pix de/ : /^Pagar .* com cartão$/ }).click();
  await expect(page).toHaveURL(/\/pizzaria-demo\/pedido\/[A-Za-z0-9_-]{43}$/);
  await expect(page.getByTestId("order-status")).toHaveText("Aguardando pagamento");
}

test.beforeAll(async ({ browser }) => {
  await setStoreStatus(browser, "Abrir agora");
});

test("super admin libera e a loja conecta o Mercado Pago", async ({ page, browser }) => {
  await loginAsAdmin(page);
  const row = page.getByRole("row", { name: /Pizzaria Demo/ });
  await expect(row.getByText("Desligado")).toBeVisible();
  await row.getByRole("button", { name: "Liberar" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Liberar" }).click();
  await expect(row.getByText("Liberado")).toBeVisible();

  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  await loginAsOwner(ownerPage);
  await ownerPage.goto("/painel/loja?aba=pedidos");
  const section = ownerPage.getByRole("region", { name: "Pagamento online" });
  await section.getByRole("link", { name: "Conectar Mercado Pago" }).click();
  await expect(ownerPage.getByTestId("mercadopago-result")).toContainText("Conta Mercado Pago conectada");
  await expect(section.getByText("Pizzaria Demo (vendas@pizzariademo.test)")).toBeVisible();
  await expect(section.getByText("Conectada", { exact: true })).toBeVisible();
  await owner.close();

  await page.reload();
  await expect(row.getByText("Conta conectada")).toBeVisible();
});

test("cliente paga com Pix e o pedido só chega à loja depois de pago", async ({ page, browser }) => {
  await placeOnlineOrder(page, "Pix pelo site");
  await expect(page.getByTestId("pix-code")).toContainText("br.gov.bcb.pix-e2e-");
  await expect(page.getByRole("img", { name: "QR Code do Pix" })).toBeVisible();
  const label = (await page.getByRole("heading", { name: /^Pedido #\d+$/ }).textContent())!.replace("Pedido ", "");

  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  await loginAsOwner(ownerPage, "/painel");
  await expect(ownerPage.getByRole("article", { name: `Pedido ${label}` })).toHaveCount(0);

  const approved = await page.request.post(`${FAKE_MP}/__test/approve-last`);
  expect(approved.ok()).toBe(true);
  // A tela recarrega a cada 3 s e consulta o Mercado Pago no máximo a cada 10 s.
  await expect(page.getByTestId("order-status")).toHaveText("Recebido — aguardando a loja", { timeout: 25_000 });
  await expect(page.getByTestId("payment-line")).toHaveText("Pago com Pix");

  await ownerPage.reload();
  const card = ownerPage.getByRole("article", { name: `Pedido ${label}` });
  await expect(card.getByTestId("paid-online")).toBeVisible();
  await owner.close();
});

test("cartão recusado permite nova tentativa; cancelar estorna", async ({ page, browser }) => {
  await page.route("https://sdk.mercadopago.com/js/v2", (route) => route.fulfill({ path: "e2e/fixtures/mercadopago-sdk.js", contentType: "text/javascript" }));
  await placeOnlineOrder(page, "Cartão pelo site");
  const label = (await page.getByRole("heading", { name: /^Pedido #\d+$/ }).textContent())!.replace("Pedido ", "");

  await page.getByLabel("Token do cartão").fill("recusado");
  await page.getByRole("button", { name: "Pagar com cartão de teste" }).click();
  await expect(page.getByTestId("card-error")).toContainText("saldo");
  await expect(page.getByTestId("order-status")).toHaveText("Aguardando pagamento");

  await page.getByLabel("Token do cartão").fill("approved");
  await page.getByRole("button", { name: "Pagar com cartão de teste" }).click();
  await expect(page.getByTestId("order-status")).toHaveText("Recebido — aguardando a loja");
  await expect(page.getByTestId("payment-line")).toHaveText("Pago com cartão final 4242");

  const owner = await browser.newContext();
  const ownerPage = await owner.newPage();
  await loginAsOwner(ownerPage, "/painel");
  const card = ownerPage.getByRole("article", { name: `Pedido ${label}` });
  await card.getByRole("button", { name: `Mais ações do pedido ${label}` }).click();
  await ownerPage.getByRole("menuitem", { name: "Cancelar pedido" }).click();
  const dialog = ownerPage.getByRole("dialog");
  await expect(dialog).toContainText("estornado ao cliente");
  await dialog.getByLabel("Motivo do cancelamento").fill("Acabou o refrigerante");
  await dialog.getByRole("button", { name: "Confirmar cancelamento" }).click();
  await expect(ownerPage.getByText(`Pedido ${label} cancelado.`)).toBeVisible();
  await owner.close();

  await page.reload();
  await expect(page.getByTestId("payment-line")).toHaveText("Pagamento estornado");
  const last = await (await page.request.get(`${FAKE_MP}/__test/last`)).json();
  expect(last.status).toBe("refunded");
});
