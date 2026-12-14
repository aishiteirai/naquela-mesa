# Roteiro de deploy (Vercel)

Tudo começa no plano gratuito (veja os limites e o uso comercial na seção 9). Nenhum segredo real deve ser colocado neste arquivo nem no repositório.

## 1. Contas

1. **GitHub**: o repositório `aishiteirai/naquela-mesa` já existe.
2. **Vercel**: entre com o GitHub.
3. **Neon** (Postgres) e **Upstash** (Redis): crie pela aba **Integrations / Marketplace** da Vercel; a integração já cria as variáveis de ambiente.
4. **Vercel Blob**: aba **Storage** (da conta ou do projeto) → **Create → Blob**. **Escolha acesso Public**: logos, banners e fotos são abertos por qualquer cliente. O acesso não pode ser mudado depois de criado; se o Blob nascer Private, os uploads falham com "Cannot use public access on a private store" e é preciso desconectá-lo, criar outro Public, conectar ao projeto e fazer *Redeploy*.
5. **Sentry**: crie um projeto do tipo "Next.js".

## 2. Criar o projeto na Vercel

1. Importe `aishiteirai/naquela-mesa`.
2. Framework: Next.js.
3. *Build Command*: deixe em branco (a Vercel usa o script `vercel-build` sozinha: `node scripts/vercel-build.mjs`).
4. Node 24 vem de `engines.node` no `package.json` (a Vercel ignora o `.nvmrc`).

O script `vercel-build` roda `drizzle-kit migrate` **somente** quando `VERCEL_ENV=production` ou `MIGRATE_ON_BUILD=1`; nos demais casos registra "migrations skipped (preview)" e roda só `next build`. A migração usa `DATABASE_URL_UNPOOLED` quando existir, nunca o pooler.

**O Preview NÃO pode compartilhar o banco de produção.** Escolha uma opção:

- **(a)** Dê ao Preview seu próprio branch/banco no Neon (`DATABASE_URL` e `DATABASE_URL_UNPOOLED` com escopo Preview) e defina `MIGRATE_ON_BUILD=1` no Preview: as migrações rodam contra o banco de preview.
- **(b)** Deixe o Preview sem migrações (sem `MIGRATE_ON_BUILD`): ele roda contra o esquema que o banco dele já tiver.

## Branches e ambientes

| Branch | Onde roda | Ambiente Vercel |
|---|---|---|
| `main` | produção | Production |
| `dev` | preview estável | Preview (URL fixa da branch: `<projeto>-git-dev-<time>.vercel.app`) |
| qualquer outra (`fix-*`, `feat-*`…) | só local | nenhum: o `vercel.json` desliga o deploy (`git.deploymentEnabled`) |

Fluxo:

1. Crie a branch de trabalho a partir da `dev` (`git switch dev && git switch -c fix-algo`) e mantenha-a local.
2. Terminado o ajuste, faça merge na `dev` e dê push: a Vercel publica o preview.
3. Validado no preview, abra PR `dev` → `main`: o merge publica em produção.
4. Apague a branch local de trabalho.

As variáveis de Preview podem ter escopo só na branch `dev` (*Environment Variables → Preview → Select a Git branch*). Como a URL da `dev` é fixa, use-a em `BETTER_AUTH_URL` e `BETTER_AUTH_TRUSTED_ORIGINS` do Preview.

## 3. Variáveis de ambiente

| Variável | Ambiente | Origem |
|---|---|---|
| `DATABASE_URL` | Production: banco de produção. Preview: banco/branch **próprio** do Preview | Neon (integração); nunca o mesmo valor nos dois ambientes |
| `DATABASE_URL_UNPOOLED` | Production: banco de produção. Preview: branch próprio (só na opção a) | Neon (integração); conexão direta, usada nas migrações |
| `MIGRATE_ON_BUILD` | Preview (só na opção a) | você define: `1` (em Production as migrações já rodam sozinhas) |
| `DATABASE_POOL_MAX` | Production e Preview | opcional; padrão `3` quando `VERCEL_ENV` existe, `10` fora da Vercel |
| `BETTER_AUTH_SECRET` | Production e Preview | `openssl rand -base64 32`; use um valor diferente no Preview |
| `BETTER_AUTH_URL` | Production | domínio final (ex.: `https://naquelamesa.com.br`) |
| `APP_URL` | Production | domínio final |
| `BETTER_AUTH_TRUSTED_ORIGINS` | Preview | URL de preview, separadas por vírgula |
| `UPSTASH_REDIS_REST_URL` | Production e Preview | Upstash (integração) |

A integração Upstash do Marketplace cria `KV_REST_API_URL` e `KV_REST_API_TOKEN` em vez dos nomes `UPSTASH_*`; o app aceita os dois (os `UPSTASH_*` têm prioridade se existirem).
| `UPSTASH_REDIS_REST_TOKEN` | Production e Preview | Upstash (integração) |
| `BLOB_STORE_ID` ou `BLOB_READ_WRITE_TOKEN` | Production e Preview | Vercel Blob: o store conectado ao projeto cria `BLOB_STORE_ID` e autentica por OIDC (sem token fixo); `BLOB_READ_WRITE_TOKEN` só é necessária fora da Vercel |
| `SENTRY_DSN` | Production e Preview | Sentry (servidor) |
| `NEXT_PUBLIC_SENTRY_DSN` | Production e Preview | Sentry (navegador; normalmente o mesmo DSN) |
| `PAYMENTS_ENABLED` | Production e Preview | `1` liga o pagamento online na plataforma (opcional; sem ela, nenhuma loja vê o recurso) |
| `MP_CLIENT_ID`, `MP_CLIENT_SECRET` | Production e Preview (com `PAYMENTS_ENABLED`) | aplicação no painel de desenvolvedores do Mercado Pago; Preview com credenciais de teste |
| `MP_WEBHOOK_SECRET` | Production e Preview | "Assinatura secreta" das notificações (Webhooks) da aplicação; com ela, notificação sem assinatura válida é recusada |
| `PAYMENT_TOKEN_KEY` | Production e Preview (com `PAYMENTS_ENABLED`) | `openssl rand -base64 32`; cifra os tokens das lojas. Valor diferente por ambiente e **nunca troque** depois de lojas conectadas (elas teriam de reconectar) |

Em Preview, `BETTER_AUTH_URL` também é obrigatória pelo app; use a URL do preview.

**Aviso:** **nunca** defina `E2E_DISABLE_RATE_LIMIT` na Vercel. Com `VERCEL_ENV=production`, o app se recusa a subir se ela existir, ou se faltarem `UPSTASH_REDIS_REST_URL`/`UPSTASH_REDIS_REST_TOKEN` ou o Blob (`BLOB_STORE_ID` ou `BLOB_READ_WRITE_TOKEN`).

O Sentry só é carregado quando `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` estão definidas. Para o ambiente do Sentry aparecer correto em preview, ative **"Automatically expose System Environment Variables"** na Vercel (para `NEXT_PUBLIC_VERCEL_ENV`).

### Pagamento online (Mercado Pago)

1. Em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app), crie a aplicação "Pagamentos online" com OAuth ("Checkout Transparente"/Bricks).
2. URL de redirecionamento: `https://<domínio>/api/pagamentos/mercadopago/callback` (uma por ambiente; precisa bater com `APP_URL`/`BETTER_AUTH_URL`).
3. Webhooks: `https://<domínio>/api/pagamentos/mercadopago/webhook`, evento **Pagamentos**; copie a assinatura secreta para `MP_WEBHOOK_SECRET`.
4. Defina as variáveis acima e `PAYMENTS_ENABLED=1`. Em `/admin`, libere a loja ("Pagamento online → Liberar"); o dono conecta a conta em **Configurações → Pedidos**.
5. No Preview, homologue com usuários de teste do Mercado Pago (vendedor conecta, comprador paga).

`MP_API_BASE_URL`/`MP_AUTH_BASE_URL` existem só para o Mercado Pago falso do E2E e são recusadas com `VERCEL_ENV=production`.

## 4. Primeiro deploy

1. Faça push na `main`.
2. A Vercel roda as migrações (só em produção) e o build.
3. Confira no log do build a mensagem "migrations applied".

## 5. Primeiro super-admin

Da máquina local, apontando para o banco de produção (a senha vai por variável de ambiente, nunca como argumento):

```bash
 DATABASE_URL="<url direta do Neon>" BETTER_AUTH_SECRET="<qualquer valor com 32+ caracteres>" BETTER_AUTH_URL="https://<seu-domínio>" ADMIN_PASSWORD="<senha forte>" npm run admin:ensure -- voce@exemplo.com "Seu Nome"
```

Rodar `admin:ensure` de novo para um e-mail que já existe **redefine a senha** dele (e o promove a super-admin).

O script carrega o cliente do banco, que valida o ambiente e exige `BETTER_AUTH_SECRET` (32+ caracteres) e `BETTER_AUTH_URL`; por isso vão no comando (o valor do secret não precisa ser o de produção). O espaço antes do comando evita que a senha fique no histórico do shell (bash/zsh com `HIST_IGNORE_SPACE`/`HISTCONTROL=ignorespace`).

## 6. Domínio

1. Em *Settings → Domains*, adicione o domínio.
2. No registrador, configure o DNS como a Vercel mostrar: registro A `76.76.21.21` para o domínio raiz e CNAME `cname.vercel-dns.com` para `www`.
3. Atualize `BETTER_AUTH_URL` e `APP_URL` para o domínio final e faça *Redeploy*.

## 7. Loja de demonstração em produção (opcional)

`seed:demo` recusa `NODE_ENV=production`. Para uma demo, rode da máquina local, com `NODE_ENV` não definido, assim (o espaço inicial evita histórico; `BETTER_AUTH_SECRET` e `BETTER_AUTH_URL` são exigidos pela validação de ambiente):

```bash
 DATABASE_URL="<url direta do Neon>" BETTER_AUTH_SECRET="<qualquer valor com 32+ caracteres>" BETTER_AUTH_URL="https://<seu-domínio>" npm run seed:demo
```

Ele **apaga e recria** a loja `pizzaria-demo` e nada mais.

## 8. Checklist de fumaça

- [ ] Cardápio abre no celular por HTTPS.
- [ ] Pedido completo, com envio no WhatsApp.
- [ ] Painel: "Iniciar atendimento" (precisa clicar de novo a cada recarga da página), alerta sonoro, notificação do navegador (só funciona em HTTPS) e tela que não apaga (Wake Lock, só HTTPS).
- [ ] Impressão em térmica 80 mm. Chrome com `--kiosk-printing` imprime sem diálogo: atalho do Windows com `chrome.exe --kiosk-printing https://<domínio>/painel`.
- [ ] Convite de dono e "Acessar como loja".
- [ ] Limite por telefone (faça **primeiro**): 6 pedidos com o mesmo telefone; o 6º mostra "Muitas tentativas…".
- [ ] Limite por IP (só depois): aguarde 10 minutos (ou use outra rede) e faça 11 pedidos seguidos com telefones diferentes; o 11º mostra "Muitas tentativas…". Sem a espera, o limite por IP já pode ter sido atingido pelos testes anteriores e o resultado seria um falso positivo.

**Atenção:** esses testes criam pedidos reais na loja. Cancele-os no painel depois (use a loja de demonstração, se existir).

- [ ] Upload de logo vai para o Blob (URL `*.public.blob.vercel-storage.com`).
- [ ] Erro de teste aparece no Sentry.
- [ ] (Com pagamento online) Loja liberada conecta o Mercado Pago; Pix de teste aprovado faz o pedido aparecer no painel com "Pago"; cancelar estorna.

## 9. Custos e limites

- **Uso comercial:** o plano Hobby (gratuito) da Vercel é só para projetos pessoais. Com o primeiro restaurante pagante, passe para o **Pro** (US$ 20/mês). No Hobby, ao passar de um limite a Vercel pausa o site em vez de cobrar.
- **Vercel Hobby:** ~1 milhão de chamadas de função e 4 h de CPU ativa por mês.
- **Neon gratuito:** 0,5 GB e 100 horas de computação por mês, somadas entre todas as lojas (é um banco só). O banco dorme após 5 min sem acesso (o primeiro acesso depois disso demora alguns segundos) e, se a cota acabar, fica parado até o mês virar. Acompanhe em **Neon → Usage**.
- **Upstash gratuito:** 500 mil comandos/mês (o rate limit só gasta comandos em cotações e pedidos).
- **Blob:** 1 GB de armazenamento.
- O painel consulta a fila a cada 5 s por aparelho aberto (15 s com a aba oculta): ~17 mil requisições/dia por tablet ligado 24 h, e o banco fica acordado enquanto um painel estiver aberto. Peça aos restaurantes para fechar o painel fora do expediente.
- Migre de plano quando chegar perto desses limites (horas de computação do Neon, banco cheio, comandos do Upstash ou Blob quase em 1 GB).

## 10. Notas de operação

- **Guarda de produção:** as exigências (Upstash, Blob, sem `E2E_DISABLE_RATE_LIMIT`) dependem de `VERCEL_ENV`, que só existe na Vercel; em hospedagem própria seria preciso definir as mesmas variáveis manualmente.
- **Migração 0012 (CHECKs):** falha se um banco já existente tiver linhas de pedido inválidas (produção nova não é afetada).
- **Limite por IP:** pode afetar muitos clientes atrás da mesma rede (CGNAT / Wi-Fi compartilhado); aceitável no MVP. Usa o primeiro item de `x-forwarded-for`. Na Vercel isso é seguro (a Vercel sobrescreve o cabeçalho); atrás de outro proxy ou em hospedagem própria seria falsificável.
- **Upstash lento ou fora do ar:** as requisições passam (limite temporariamente desligado) e o erro é registrado em log ("rate limit indisponível"). Disponibilidade acima de rigor.
- **Tamanho de corpo:** funções da Vercel aceitam corpos de até ~4,5 MB. O painel redimensiona imagens para no máximo 1200 px em WebP antes de enviar; só se bate nesse limite se o navegador não conseguir redimensionar (aparece um erro genérico).
- **Pagamento online:** pedido Pix/cartão fica invisível para a loja até ser aprovado e vence em 15 min (cancelado sozinho). A confirmação chega pelo webhook ou pela consulta da tela do pedido e da fila do painel (não há cron). Pagamento aprovado depois de vencer é estornado sozinho.
- **Upload:** imagens vão para o Vercel Blob (que precisa ser Public). Limpeza de órfãs e cota por loja ainda não existem.
- **SSL do Postgres:** as URLs do Neon vêm com `sslmode=require`; o app troca para `sslmode=verify-full` ao conectar (o mesmo comportamento que o `pg` já aplicava), o que tira o aviso "SECURITY WARNING: The SSL modes 'prefer', 'require'…" dos logs.
