# Plano — Pagamento online (Pix e cartão) com Mercado Pago

**Spec:** `docs/superpowers/specs/2026-12-13-pagamento-online-design.md` (aprovado em 2026-12-13).

**Goal:** a loja liberada pelo super admin conecta a conta Mercado Pago dela; o cliente paga com Pix (QR na tela do pedido) ou cartão (Card Payment Brick) e o pedido só chega à cozinha depois de aprovado.

## Ajustes ao spec decididos na implementação

1. **Sem PKCE no OAuth.** O PKCE do Mercado Pago precisa ser ligado na aplicação; enviar `code_verifier` numa aplicação sem PKCE quebra a troca do código. O `state` assinado (HMAC com `BETTER_AUTH_SECRET`, ligado a loja, usuário e sessão, 10 min) protege contra CSRF.
2. **Sem Vercel Cron.** No plano Hobby o cron só roda uma vez por dia. A expiração do Pix é preguiçosa: roda quando a tela do pedido é lida e quando o painel consulta a versão da fila (`/api/painel/pedidos/versao`, a cada 5 s com o painel aberto). `CRON_SECRET` sai do spec.
3. **Chaves "Pix online" e "Cartão online" ficam na linha de `store_payment_accounts`** (`pix_enabled`, `card_enabled`), não no jsonb `payment_methods`: o formulário de operação regrava esse jsonb inteiro e zeraria as chaves.
4. **Sem rota `/api/pedidos/[token]/pagamento`.** A tela de acompanhamento já recarrega sozinha (a cada 3 s enquanto o pagamento está pendente) e sincroniza o pagamento no servidor ao renderizar, com intervalo mínimo de 10 s por tentativa.

## Arquitetura

- `src/modules/payments/` (novo): `schema.ts`, `crypto.ts`, `mercadopago/{client,oauth,webhook,status}.ts`, `accounts.ts` (conexão e disponibilidade), `service.ts` (`startPayment`, `syncPayment`, `refundOrderPayment`, `expireOverdue`, `handleWebhook`).
- `src/modules/orders`: `payment_status`, `payment_due_at`, `paid_at`; `PAYMENT_METHODS` + `pix_online`, `card_online`; `visibleToStore()` (SQL) usado por fila, versão, histórico, métricas e impressão; `transitionOrder` chama o estorno antes de cancelar pedido pago online.
- `stores.online_payments_allowed` (só super admin).
- Rotas: `/painel/pagamentos/mercadopago/conectar` (redireciona ao MP), `/api/pagamentos/mercadopago/callback`, `/api/pagamentos/mercadopago/webhook`.
- UI: admin (chave por loja), painel (seção Pagamento online), checkout (Pix/Cartão + e-mail + Brick), acompanhamento (QR, copiar, cronômetro, estado do pagamento), selo "Pago" no card e na comanda.
- E2E: `e2e/fake-mercadopago.mjs` (servidor HTTP local que imita OAuth, `/users/me`, `/v1/payments` e reembolsos, com rota de teste para aprovar um Pix) e `e2e/fixtures/mercadopago-sdk.js` (Brick falso servido por `page.route` no lugar de `sdk.mercadopago.com`).

## Tarefas

1. **Dados.** Colunas e tabelas do spec §5; migração gerada pelo drizzle-kit; tipos e labels (`pix_online` "Pix pelo site", `card_online` "Cartão pelo site"); env (`PAYMENTS_ENABLED`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`, `PAYMENT_TOKEN_KEY`, `MP_API_BASE_URL`/`MP_AUTH_BASE_URL` proibidas em produção). Testes do env.
2. **Módulo payments.** Cifra (AES-256-GCM), assinatura do webhook, mapeamento de status e mensagens de recusa, cliente HTTP com timeout e idempotência, OAuth (URL, troca, refresh, `/users/me`), contas (conectar, desconectar, chaves, `needs_reconnect`, disponibilidade com a flag), service. Unitários + integração com MP falso injetado.
3. **Pedidos.** Checkout aceita forma online (também na retirada) só com disponibilidade; e-mail obrigatório nessas formas; pedido nasce `pending` com validade; visibilidade na fila/versão/histórico/métricas/impressão; estorno ao cancelar; expiração preguiçosa. Integração.
4. **Rotas e actions.** Conectar/callback, webhook, actions do painel (desconectar, chaves) e do admin (liberar/retirar, com auditoria); `placeOrderAction` inicia o pagamento e devolve Pix ou resultado do cartão; `retryCardPaymentAction` para nova tentativa com o mesmo pedido.
5. **UI.** Admin, painel, checkout, acompanhamento, card, comanda.
6. **E2E e fechamento.** Servidor falso no `webServer` do Playwright, specs de Pix aprovado, cartão aprovado, cartão recusado e nova tentativa, liberação pelo admin e conexão pelo painel; docs (`deploy.md`, `.env.example`); lint, tipos, unit, integração, build e E2E completos.
