import { appUrl } from "@/shared/env";

/** Endereço de retorno do OAuth; precisa estar cadastrado igual na aplicação do Mercado Pago. */
export function mercadoPagoRedirectUri(): string {
  return new URL("/api/pagamentos/mercadopago/callback", appUrl()).toString();
}

/** Volta para a aba de pedidos da configuração da loja com o resultado da conexão. */
export function settingsUrl(result: "conectado" | "erro" | "cancelado" | "indisponivel"): URL {
  const url = new URL("/painel/loja", appUrl());
  url.searchParams.set("aba", "pedidos");
  url.searchParams.set("mercadopago", result);
  return url;
}
