// Mercado Pago falso para o E2E: OAuth, pagamentos (Pix e cartão), estornos e rotas de teste.
// Cartão: token "approved" aprova; qualquer outro recusa por saldo. Pix nasce pendente até POST /__test/approve-last.
import { createServer } from "node:http";

const port = Number(process.env.FAKE_MP_PORT ?? 4010);
const payments = new Map();
const byIdempotency = new Map();
let seq = 9_000_000;
// PNG 1x1 transparente.
const QR_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

function send(res, status, body) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const path = url.pathname;

  if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true });

  if (req.method === "GET" && path === "/authorization") {
    const redirect = new URL(url.searchParams.get("redirect_uri"));
    redirect.searchParams.set("code", "codigo-e2e");
    redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
    res.writeHead(302, { location: redirect.toString() });
    return res.end();
  }

  if (req.method === "POST" && path === "/oauth/token") {
    const body = await readJson(req);
    if (body.grant_type === "authorization_code" && body.code !== "codigo-e2e") return send(res, 400, { error: "invalid_grant" });
    return send(res, 200, { access_token: "APP_USR-e2e-access", refresh_token: "TG-e2e-refresh", expires_in: 15_552_000, user_id: 4242, public_key: "APP_USR-e2e-public" });
  }

  if (req.method === "GET" && path === "/users/me") return send(res, 200, { id: 4242, first_name: "Pizzaria", last_name: "Demo", email: "vendas@pizzariademo.test" });

  if (req.method === "POST" && path === "/v1/payments") {
    const key = req.headers["x-idempotency-key"];
    const body = await readJson(req);
    if (key && byIdempotency.has(key)) return send(res, 201, payments.get(byIdempotency.get(key)));
    const id = (seq += 1);
    const pix = body.payment_method_id === "pix";
    const status = pix ? "pending" : body.token === "approved" ? "approved" : "rejected";
    const payment = {
      id,
      status,
      status_detail: status === "rejected" ? "cc_rejected_insufficient_amount" : status === "approved" ? "accredited" : "pending_waiting_transfer",
      transaction_amount: body.transaction_amount,
      date_of_expiration: pix ? body.date_of_expiration : null,
      card: pix ? null : { last_four_digits: "4242" },
      point_of_interaction: pix ? { transaction_data: { qr_code: `00020126580014br.gov.bcb.pix-e2e-${id}`, qr_code_base64: QR_PNG } } : null,
    };
    payments.set(String(id), payment);
    if (key) byIdempotency.set(key, String(id));
    return send(res, 201, payment);
  }

  const refund = /^\/v1\/payments\/(\d+)\/refunds$/.exec(path);
  if (req.method === "POST" && refund) {
    const payment = payments.get(refund[1]);
    if (!payment) return send(res, 404, { message: "not found" });
    payment.status = "refunded";
    return send(res, 201, { id: Date.now(), payment_id: payment.id, status: "approved" });
  }

  const get = /^\/v1\/payments\/(\d+)$/.exec(path);
  if (req.method === "GET" && get) {
    const payment = payments.get(get[1]);
    return payment ? send(res, 200, payment) : send(res, 404, { message: "not found" });
  }

  if (req.method === "POST" && path === "/__test/approve-last") {
    const last = [...payments.values()].filter((payment) => payment.status === "pending").at(-1);
    if (!last) return send(res, 404, { message: "nenhum pendente" });
    last.status = "approved";
    last.status_detail = "accredited";
    return send(res, 200, { id: last.id });
  }

  if (req.method === "GET" && path === "/__test/last") return send(res, 200, [...payments.values()].at(-1) ?? null);

  send(res, 404, { message: "rota desconhecida" });
}).listen(port, () => console.log(`Mercado Pago falso em http://localhost:${port}`));
