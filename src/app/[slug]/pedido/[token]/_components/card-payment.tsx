"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { uuid } from "@/shared/uuid";
import { payWithCardAction } from "@/app/[slug]/pedido/[token]/actions";

const SDK_URL = "https://sdk.mercadopago.com/js/v2";

type BrickFormData = {
  token: string;
  issuer_id?: string | number | null;
  payment_method_id: string;
  installments?: number;
  payer?: { email?: string; identification?: { type?: string; number?: string } };
};

type BrickController = { unmount: () => void };
type MercadoPagoSdk = new (
  publicKey: string,
  options: { locale: string },
) => {
  bricks: () => { create: (name: "cardPayment", containerId: string, settings: Record<string, unknown>) => Promise<BrickController> };
};

declare global {
  interface Window {
    MercadoPago?: MercadoPagoSdk;
  }
}

let sdkPromise: Promise<MercadoPagoSdk> | null = null;

function loadSdk(): Promise<MercadoPagoSdk> {
  if (window.MercadoPago) return Promise.resolve(window.MercadoPago);
  sdkPromise ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SDK_URL;
    script.async = true;
    script.onload = () => (window.MercadoPago ? resolve(window.MercadoPago) : reject(new Error("SDK sem MercadoPago")));
    script.onerror = () => {
      sdkPromise = null;
      reject(new Error("SDK do Mercado Pago não carregou"));
    };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

/** Card Payment Brick do Mercado Pago: os dados do cartão ficam no iframe dele; o servidor recebe só o token. */
export function CardPayment({ slug, token, publicKey, amountCents }: { slug: string; token: string; publicKey: string; amountCents: number }) {
  const router = useRouter();
  const containerId = `card-brick-${useId().replace(/:/g, "")}`;
  const [error, setError] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const submitting = useRef(false);

  useEffect(() => {
    let controller: BrickController | null = null;
    let cancelled = false;
    loadSdk()
      .then(async (MercadoPago) => {
        if (cancelled) return;
        const mp = new MercadoPago(publicKey, { locale: "pt-BR" });
        controller = await mp.bricks().create("cardPayment", containerId, {
          initialization: { amount: amountCents / 100 },
          customization: { paymentMethods: { maxInstallments: 1 }, visual: { hidePaymentButton: false } },
          callbacks: {
            onReady: () => {},
            onError: () => setError("Não foi possível validar o cartão. Confira os dados."),
            onSubmit: async (formData: BrickFormData) => {
              if (submitting.current) return;
              submitting.current = true;
              setError(null);
              try {
                const result = await payWithCardAction(slug, token, {
                  token: formData.token,
                  paymentMethodId: formData.payment_method_id,
                  issuerId: formData.issuer_id == null ? null : String(formData.issuer_id),
                  installments: formData.installments ?? 1,
                  email: formData.payer?.email ?? "",
                  identification:
                    formData.payer?.identification?.type && formData.payer.identification.number
                      ? { type: formData.payer.identification.type, number: formData.payer.identification.number }
                      : null,
                  attemptKey: uuid(),
                });
                if (!result.ok) setError(result.message);
                else if (result.card?.outcome === "failed") setError(result.card.message);
                router.refresh();
              } finally {
                submitting.current = false;
              }
            },
          },
        });
        if (cancelled) controller.unmount();
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
      controller?.unmount();
    };
  }, [publicKey, amountCents, containerId, slug, token, router]);

  return (
    <div className="flex flex-col gap-3">
      {error && (
        <Alert variant="destructive" data-testid="card-error">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {loadFailed ? (
        <Alert variant="destructive">
          <AlertDescription>O formulário do cartão não carregou. Confira a conexão e recarregue a página.</AlertDescription>
        </Alert>
      ) : (
        <div id={containerId} data-testid="card-brick" />
      )}
    </div>
  );
}
