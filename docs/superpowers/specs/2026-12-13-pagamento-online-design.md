# Pagamento online (Pix e cartão) com Mercado Pago

- **Data:** 2026-12-13
- **Status:** aguardando revisão
- **Branch:** `claude/frontend-reforma-mmdfui` (PR para `dev`)
- **Decisões do dono do produto:** gateway Mercado Pago; o dinheiro cai na conta Mercado Pago **da própria loja** (sem split, sem a plataforma tocar no dinheiro); pagamento online vem antes do WhatsApp automático.
- **Depende de:** spec do MVP (`2026-10-13-naquela-mesa-mvp-design.md`), que já previa `PaymentProvider` e pagamento offline.
- **Roadmap depois deste spec:** §13 (WhatsApp Cloud API: notificações e, depois, pedido pelo chat).

## 1. Objetivo

O cliente paga o pedido no próprio cardápio, sem sair do site:

- **Pix:** QR Code e "copia e cola" na tela do pedido; a confirmação chega sozinha.
- **Cartão de crédito ou débito:** formulário seguro do Mercado Pago dentro do checkout (o número do cartão nunca passa pelo nosso servidor).

A cozinha só recebe o pedido **depois** do pagamento aprovado. Dinheiro, cartão na entrega, Pix pela chave e pagamento na retirada continuam como hoje.

## 2. Decisões tomadas por mim (revisar)

| # | Ponto | Decisão |
|---|---|---|
| D1 | Como a loja liga o Mercado Pago | **OAuth do Mercado Pago**: botão "Conectar Mercado Pago" no painel; o dono entra na conta dele e autoriza. Nada de colar chaves. |
| D2 | Integração do cartão | **Card Payment Brick** (SDK oficial `@mercadopago/sdk-react`) com a `public_key` da loja. Tokeniza o cartão no navegador; o servidor só recebe o token. Mantém o cliente no site. |
| D3 | Integração do Pix | **API de Pagamentos** direto (`payment_method_id: "pix"`), QR exibido por nós. Sem Brick para o Pix: a tela do pedido já é o lugar certo para o QR. |
| D4 | Quando o pedido entra na fila | Só com pagamento `approved`. Antes disso o pedido existe, o cliente vê "aguardando pagamento", mas a fila, o alerta sonoro e as métricas ignoram. |
| D5 | Validade do Pix | 15 minutos. Vencido sem pagamento → pedido cancelado automaticamente ("Pix não pago a tempo"). O cliente pode gerar um novo pedido. |
| D6 | Cartão recusado | O pedido continua aguardando; o cliente tenta outro cartão ou troca para Pix na mesma tela, até a validade (D5). Sem cobrança duplicada: chave de idempotência por tentativa. |
| D7 | Cancelamento de pedido pago | Ao cancelar no painel um pedido pago online, o sistema pede o estorno total ao Mercado Pago na hora. Se o estorno falhar, o cancelamento não acontece e o painel mostra o erro. |
| D8 | E-mail do cliente | O Mercado Pago exige `payer.email`. Campo **E-mail** aparece no checkout só quando a forma escolhida é online, obrigatório nesse caso. Não é usado para mais nada. |
| D9 | Parcelamento | Desligado no início (1x). Configurável depois; juros de parcelamento seriam do cliente. |
| D10 | Taxa da plataforma | Nenhuma (`application_fee` ausente). Cobrança do Naquela Mesa continua fora do sistema. |
| D11 | Quais formas online a loja oferece | Duas chaves independentes no painel: "Pix online" e "Cartão online". Só aparecem depois de conectar o Mercado Pago. Ligar "Pix online" esconde o "Pix pela chave" do cliente (evita duas opções de Pix). |
| D12 | Quem libera o pagamento online | **Decisão do dono do produto:** é um recurso que o super admin libera ou não por loja (§4.4). Loja sem liberação não vê nada de pagamento online: o Naquela Mesa é só cardápio e pedido, com pagamento na entrega/balcão como hoje. Retirar a liberação de uma loja conectada desliga as formas online na hora (a conexão fica guardada para uma reativação). |

## 3. Experiência do cliente

### 3.1 Checkout (`/[slug]/cart`, passo "Pagamento")

Formas, na ordem: **Pix (pague agora)**, **Cartão (pague agora)**, depois as offline de hoje.

- Escolheu uma online → aparece o campo E-mail (D8).
- **Cartão:** o Brick aparece abaixo das opções, com os campos do cartão, titular e CPF. O botão "Confirmar pedido" vira "Pagar R$ 54,90".
- **Pix:** o botão vira "Gerar Pix de R$ 54,90".

### 3.2 Depois de confirmar

- **Cartão aprovado na hora:** vai direto para a tela de acompanhamento ("Pagamento aprovado · Pedido #0163 recebido").
- **Cartão em análise** (`in_process`): tela de acompanhamento com "Pagamento em análise"; atualiza sozinha.
- **Cartão recusado:** continua no checkout com a mensagem do Mercado Pago traduzida ("Cartão recusado: saldo insuficiente") e o Brick pronto para outra tentativa.
- **Pix:** tela de acompanhamento com bloco "Pague com Pix": QR Code, botão "Copiar código Pix", valor e cronômetro "expira em 14:32". Quando o pagamento cai, o bloco vira "Pagamento confirmado" sem recarregar.

### 3.3 Acompanhamento (`/[slug]/pedido/[token]`)

Ganha uma linha de pagamento: "Pago com Pix", "Pago com cartão final 4242", "Aguardando pagamento", "Pix expirado" ou "Estornado". A linha do tempo de status só começa quando o pagamento é aprovado.

## 4. Experiência da loja (painel)

### 4.1 Configurações → Pedidos e pagamento

Seção nova **Pagamento online**, visível só para lojas liberadas pelo super admin (D12):

- Desconectado: texto curto ("Receba Pix e cartão no cardápio. O dinheiro cai na sua conta Mercado Pago.") e botão **Conectar Mercado Pago**.
- Conectado: "Conectado à conta Mercado Pago de *Nome* (*e-mail*)", chaves "Pix online" e "Cartão online" (D11), botão **Desconectar**.
- Token expirado ou revogado: aviso âmbar "Reconecte o Mercado Pago para voltar a receber online" e as formas online somem do cardápio até reconectar.

### 4.2 Fila e cards

- Pedidos online só aparecem quando pagos (D4). O card ganha selo **Pago · Pix** ou **Pago · Cartão** e a comanda imprime "PAGO ONLINE — não cobrar".
- Cancelar pedido pago: o diálogo avisa "O valor de R$ 54,90 será estornado ao cliente" (D7).

### 4.3 Histórico e métricas

Coluna/filtro de forma de pagamento inclui as online. Pedidos nunca pagos (Pix expirado) ficam fora do faturamento, como os cancelados.

### 4.4 Super admin (`/admin`)

- Na lista de lojas, coluna **Pagamento online**: "Não liberado", "Liberado · não conectado" ou "Liberado · conectado".
- Na loja, chave **Liberar pagamento online (Mercado Pago)**, desligada por padrão, também no formulário de criar loja. Cada mudança vai para o registro de auditoria (`audit`), como o acesso de suporte.
- Desligar numa loja conectada pede confirmação ("O cardápio deixa de aceitar Pix e cartão online agora. Pedidos aguardando pagamento continuam até vencer.").

## 5. Modelo de dados

### 5.1 `PAYMENT_METHODS`

Acrescenta `pix_online` e `card_online`. `pix` continua sendo "Pix pela chave" (offline).

### 5.2 `orders`

| Coluna | Tipo | Uso |
|---|---|---|
| `payment_status` | text, default `not_required` | `not_required` (offline) · `pending` · `approved` · `rejected` · `expired` · `refunded` |
| `payment_due_at` | timestamptz null | validade do Pix (D5) |
| `paid_at` | timestamptz null | quando aprovou; o pedido entra na fila e o "tempo do pedido" do card conta a partir daqui |

Status de pedido (`ORDER_STATUSES`) **não muda**: um pedido online nasce `received` com `payment_status = pending`. A fila filtra `payment_status in ('not_required','approved')`. Isso evita mexer em todas as transições.

### 5.3 `order_payments` (uma linha por tentativa)

`id`, `order_id`, `provider` (`mercadopago`), `provider_payment_id` (único), `method` (`pix`/`card`), `status` (status bruto do MP), `status_detail`, `amount_cents`, `card_last_four`, `pix_qr_code`, `pix_qr_code_base64`, `expires_at`, `idempotency_key` (único), `created_at`, `updated_at`.

### 5.4 `store_payment_accounts`

`store_id` (PK), `provider`, `provider_user_id`, `account_label` (nome/e-mail mostrados no painel), `public_key`, `access_token_enc`, `refresh_token_enc`, `token_expires_at`, `status` (`active`/`needs_reconnect`), `connected_at`.

Tokens cifrados com AES-256-GCM; chave em `PAYMENT_TOKEN_KEY` (32 bytes base64). Nunca saem do servidor nem aparecem em log ou Sentry (o filtro do Sentry ganha os campos).

### 5.5 `storePaymentMethods` (jsonb da loja)

Ganha `pixOnline: boolean` e `cardOnline: boolean` (default `false`), que a loja controla. Só valem se a loja estiver liberada (§5.6) e houver conta `active`.

### 5.6 `stores.online_payments_allowed`

Coluna boolean, default `false`, que **só o super admin altera** (fica fora do jsonb que o dono edita, para o painel da loja não conseguir se liberar). Uma única função decide se o cardápio oferece pagamento online: `onlinePaymentsAvailable(store, account) = PAYMENTS_ENABLED && store.onlinePaymentsAllowed && account?.status === "active"`, usada pelo checkout, pelo `quoteOrder` (recusa `pix_online`/`card_online` quando falsa) e pelo painel.

## 6. Arquitetura

```
src/modules/payments/
  provider.ts        # interface PaymentProvider
  mercadopago/
    client.ts        # fetch para api.mercadopago.com (timeout, idempotência, erros → DomainError)
    oauth.ts         # URL de autorização (com state + PKCE), troca de code, refresh
    provider.ts      # MercadoPagoProvider implements PaymentProvider
    webhook.ts       # validação de x-signature
  crypto.ts          # cifra/decifra tokens
  service.ts         # startPayment, syncPayment, refundOrder, expireOverdue
  schema.ts
```

```ts
interface PaymentProvider {
  createPix(account, input): Promise<ProviderPayment>;      // QR + validade
  createCard(account, input): Promise<ProviderPayment>;     // token do Brick
  getPayment(account, providerPaymentId): Promise<ProviderPayment>;
  refund(account, providerPaymentId): Promise<void>;
}
```

Regra central: **o status do pagamento só muda depois de consultar o Mercado Pago** (`getPayment`). Webhook e polling apenas disparam a consulta; o corpo do webhook nunca é confiado.

`syncPayment(orderId)` é idempotente: lê o pagamento no MP, atualiza `order_payments` e, se aprovado e o pedido ainda está `pending`, grava `payment_status = approved`, `paid_at = now()` e um `order_status_events` — numa transação com `select … for update` no pedido, para webhook e polling simultâneos não duplicarem.

## 7. Fluxos no servidor

### 7.1 Conectar (OAuth)

1. `GET /painel/pagamentos/mercadopago/conectar` (dono logado): gera `state` (assinado, ligado à loja e à sessão, 10 min) e `code_verifier` (cookie httpOnly), redireciona para `auth.mercadopago.com/authorization`.
2. `GET /api/pagamentos/mercadopago/callback?code&state`: valida `state`, troca o `code` em `POST /oauth/token`, lê `GET /users/me` para o rótulo, grava `store_payment_accounts`, volta para Configurações com "Mercado Pago conectado".
3. Refresh: antes de usar, se `token_expires_at` < 7 dias, renova com `refresh_token`. Falha de refresh → `needs_reconnect` (§4.1).
4. Desconectar: apaga a linha e desliga `pixOnline`/`cardOnline`. Pedidos pendentes daquela loja expiram normalmente.

### 7.2 Pedido com Pix

1. `placeOrderAction` cria o pedido (como hoje) com `payment_method = pix_online`, `payment_status = pending`, `payment_due_at = now + 15 min`.
2. Chama `startPayment` → `POST /v1/payments` com `transaction_amount`, `payment_method_id: "pix"`, `payer.email`, `external_reference = order.id`, `notification_url = /api/pagamentos/mercadopago/webhook?loja=<storeId>`, `date_of_expiration`, header `X-Idempotency-Key`.
3. Grava a tentativa com QR e devolve o caminho de acompanhamento.
4. A tela de acompanhamento consulta `/api/pedidos/[token]/pagamento` a cada 3 s enquanto `pending` (essa rota chama `syncPayment` no máximo a cada 10 s por pedido, para não depender só do webhook).

### 7.3 Pedido com cartão

1. O Brick tokeniza e entrega `token`, `payment_method_id`, `issuer_id`, `installments`, `payer.identification`.
2. `placeOrderAction` cria o pedido (`card_online`, `pending`) e chama `startPayment` com o token.
3. Resposta `approved` → `syncPayment` aprova na hora e o pedido já entra na fila. `in_process` → acompanhamento. `rejected` → o pedido continua `pending` e o checkout mostra o motivo; nova tentativa reaproveita o mesmo pedido (mesma `idempotencyKey` do pedido, nova chave por tentativa).

### 7.4 Webhook

`POST /api/pagamentos/mercadopago/webhook`: valida `x-signature` (HMAC-SHA256 com `MP_WEBHOOK_SECRET` sobre `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`), acha a tentativa por `provider_payment_id` e chama `syncPayment`. Responde 200 rápido; assinatura inválida → 401. Rate limit por IP.

### 7.5 Expiração e estorno

- `expireOverdue()`: pedidos `pending` com `payment_due_at` vencido → antes, uma última `getPayment` (o Pix pode ter caído no último segundo); se não aprovado, `payment_status = expired`, status `cancelled`, motivo "Pix não pago a tempo". Roda num Vercel Cron a cada 5 min (`/api/cron/pagamentos`, protegido por `CRON_SECRET`) e também sob demanda quando a tela de acompanhamento lê o pedido.
- Estorno (D7): `transitionOrder(..., "cancelled")` em pedido `approved` chama `refund` antes de gravar; sucesso → `payment_status = refunded`.

## 8. Segurança

- Valor cobrado vem sempre do `quoteOrder` do servidor, nunca do cliente.
- Cartão: só token do Brick; nada de PAN/CVV no nosso servidor (escopo PCI mínimo, SAQ A).
- Tokens OAuth cifrados (§5.4); `state` assinado contra CSRF; PKCE.
- Webhook com assinatura obrigatória; status sempre relido do MP.
- Idempotência dupla: pedido (`idempotencyKey` de hoje) e tentativa (`X-Idempotency-Key`).
- Rate limit nas rotas novas públicas (webhook, consulta de pagamento).
- Sentry: filtro remove `access_token`, `refresh_token`, `token`, `payer`, `qr_code`.

## 9. Variáveis de ambiente

| Nome | Uso |
|---|---|
| `MP_CLIENT_ID`, `MP_CLIENT_SECRET` | aplicação do Naquela Mesa no painel de desenvolvedores do Mercado Pago (OAuth) |
| `MP_WEBHOOK_SECRET` | assinatura das notificações |
| `PAYMENT_TOKEN_KEY` | cifra dos tokens (32 bytes base64) |

Obrigatórias com `VERCEL_ENV=production` **somente se** o pagamento online estiver habilitado na plataforma (`PAYMENTS_ENABLED=1`). Sem isso, nenhuma loja vê o recurso, mesmo liberada, e nada muda. Com ele ligado, a liberação continua por loja (D12).

## 10. O que você precisa fazer fora do código

1. Criar a aplicação no [painel de desenvolvedores do Mercado Pago](https://www.mercadopago.com.br/developers/panel/app) (tipo "Pagamentos online", com OAuth), cadastrar a URL de redirecionamento `https://<domínio>/api/pagamentos/mercadopago/callback` e a de webhook.
2. Criar usuários de teste (vendedor e comprador) para homologar no preview (`dev`).
3. Pôr as variáveis do §9 na Vercel (Preview com credenciais de teste, Production com as reais).

## 11. Testes

- **Unitários:** cifra de token; assinatura do webhook; mapeamento status MP → `payment_status`; tradução de `status_detail` para mensagens em português; cálculo de validade.
- **Integração (Postgres real, MP falso):** checkout recusa forma online em loja não liberada, mesmo conectada; dono da loja não consegue alterar `online_payments_allowed`; `syncPayment` idempotente e concorrente; expiração com última consulta; cancelamento com estorno (sucesso e falha); fila ignorando pendentes; métricas ignorando expirados.
- **E2E:** servidor de mentira do Mercado Pago (rota local ligada por `MP_API_BASE_URL` só fora de produção) para Pix aprovado, Pix expirado, cartão aprovado, cartão recusado e nova tentativa, conectar/desconectar no painel; super admin libera e retira a liberação, e o painel e o cardápio da loja seguem a chave.
- Homologação manual no preview com usuários de teste do MP antes de ligar em produção.

## 12. Fora deste spec

Parcelamento com juros, split/comissão, assinatura do Naquela Mesa cobrada das lojas, Apple/Google Pay, salvar cartão do cliente, estorno parcial.

## 13. Roadmap seguinte: WhatsApp Cloud API (spec própria)

Decisão do dono: **API oficial da Meta**.

**Fase 2 — notificações automáticas.** O Naquela Mesa se cadastra como *Tech Provider* na Meta; cada loja conecta o número pelo **Embedded Signup** (o número passa a ser do WhatsApp Business Platform e sai do app comum). Mensagens de status ("recebido", "saiu para entrega", "pronto para retirar", "pagamento confirmado") vão por **templates aprovados**, enviadas automaticamente nas transições. O botão `wa.me` de hoje continua como reserva para lojas sem número conectado. Custo por conversa iniciada pela empresa, cobrado da conta Meta da loja.

**Fase 3 — pedido pelo chat.** Webhook de mensagens recebidas; o cliente manda "oi" e recebe o cardápio como **WhatsApp Flow** ou mensagens interativas (listas e botões), monta o pedido, escolhe entrega/retirada e paga com o Pix online deste spec. O pedido nasce com `channel = 'whatsapp'`, que já existe no modelo.

Pontos a decidir na spec da Fase 2: quem paga a conta Meta (loja ou plataforma), aprovação de templates, verificação de empresa na Meta, e o que fazer com lojas que querem manter o número no app comum.

## 14. Ajustes feitos na implementação

- **Sem PKCE no OAuth:** o `state` é assinado (HMAC) e amarrado a loja, usuário e sessão, com validade de 10 min.
- **Sem cron:** a expiração é preguiçosa: roda ao abrir a tela do pedido e na consulta de versão da fila do painel, que também consulta pagamentos pendentes (para funcionar sem webhook) e repete estornos que falharam.
- **Sem rota `/api/pedidos/[token]/pagamento`:** a tela do pedido recarrega a cada 3 s com Pix pendente e consulta o Mercado Pago no máximo a cada 10 s por tentativa.
- **Chaves Pix/Cartão** ficam em `store_payment_accounts` (não no jsonb da loja).
- **Cartão é pago na tela do pedido:** o checkout cria o pedido e leva direto ao acompanhamento, que mostra o QR do Pix ou o Card Payment Brick (à vista), com nova tentativa e "Pagar com Pix". Um lugar só para o Brick.
- **`orders.payer_email`:** e-mail do pagador guardado no pedido online (o Mercado Pago exige no Pix); nunca aparece no acompanhamento.
- **Módulos:** `order_payments` e o ciclo de pagamento do pedido ficam no módulo `orders` (`online-payment.ts`); `payments` cuida de conta, OAuth, cliente HTTP, cripto e webhook.
- **Referrer-Policy `no-referrer`** na tela do pedido: o token do link não vaza para o SDK do Mercado Pago.

