"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { OrderPaymentView } from "@/modules/orders";
import { generatePixAction, switchToPixAction } from "@/app/[slug]/pedido/[token]/actions";
import { CardPayment } from "./card-payment";
import { PixPayment } from "./pix-payment";

/** Pagamento pendente: Pix (QR) ou cartão (Brick), com nova tentativa e troca para Pix. */
export function OnlinePaymentPanel({ slug, token, payment, totalCents }: { slug: string; token: string; payment: OrderPaymentView; totalCents: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function act(action: (slug: string, token: string) => Promise<{ ok: true } | { ok: false; message: string }>) {
    startTransition(async () => {
      setError(null);
      const result = await action(slug, token);
      if (!result.ok) setError(result.message);
      router.refresh();
    });
  }

  return (
    <Card data-testid="online-payment">
      <CardContent className="flex flex-col gap-4">
        {error && (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {payment.method === "pix" &&
          (payment.pix ? (
            <PixPayment pix={payment.pix} />
          ) : (
            <div className="flex flex-col gap-3 text-center">
              <p>Não conseguimos gerar o Pix agora.</p>
              <Button type="button" disabled={pending} onClick={() => act(generatePixAction)}>
                {pending ? "Gerando..." : "Gerar Pix"}
              </Button>
            </div>
          ))}
        {payment.method === "card" &&
          (payment.inReview ? (
            <p data-testid="card-in-review" className="text-center">
              Pagamento em análise pelo Mercado Pago. Assim que for aprovado, o pedido vai para a loja.
            </p>
          ) : (
            <>
              {payment.lastFailure && (
                <Alert variant="destructive" data-testid="card-last-failure">
                  <AlertDescription>{payment.lastFailure}</AlertDescription>
                </Alert>
              )}
              {payment.publicKey ? (
                <CardPayment slug={slug} token={token} publicKey={payment.publicKey} amountCents={totalCents} />
              ) : (
                <p className="text-center text-muted-foreground">O pagamento com cartão não está disponível agora.</p>
              )}
              {payment.canSwitchToPix && (
                <Button type="button" variant="outline" disabled={pending} onClick={() => act(switchToPixAction)}>
                  {pending ? "Gerando Pix..." : "Pagar com Pix"}
                </Button>
              )}
            </>
          ))}
      </CardContent>
    </Card>
  );
}
