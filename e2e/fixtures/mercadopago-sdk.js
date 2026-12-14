// SDK falso do Mercado Pago para o E2E: o Card Payment Brick vira um campo "Token do cartão" e um botão.
window.MercadoPago = class {
  constructor(publicKey) {
    this.publicKey = publicKey;
  }
  bricks() {
    return {
      create: async (_name, containerId, settings) => {
        const container = document.getElementById(containerId);
        const label = document.createElement("label");
        label.textContent = "Token do cartão";
        const input = document.createElement("input");
        input.name = "fake-card-token";
        label.appendChild(input);
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = "Pagar com cartão de teste";
        button.addEventListener("click", () => {
          settings.callbacks.onSubmit({
            token: input.value,
            issuer_id: "25",
            payment_method_id: "visa",
            installments: 1,
            payer: { email: "cliente@exemplo.com", identification: { type: "CPF", number: "12345678909" } },
          });
        });
        container.append(label, button);
        settings.callbacks.onReady?.();
        return { unmount: () => container.replaceChildren() };
      },
    };
  }
};
