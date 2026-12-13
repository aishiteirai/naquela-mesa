"use client";

import { useSearchParams } from "next/navigation";
import { useActionState, useId, useState, useTransition } from "react";
import { ActionForm } from "@/app/_components/action-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { idleState } from "@/app/_lib/action-state";
import { FormMessage, SubmitButton } from "@/app/_components/form-fields";
import { runPanelAction } from "@/app/painel/_components/run-panel-action";
import { disconnectPaymentAccountAction, savePaymentMethodsAction } from "@/app/painel/(shell)/loja/actions";

export type OnlinePaymentAccount = { status: "active" | "needs_reconnect"; label: string; pixEnabled: boolean; cardEnabled: boolean } | null;

const CONNECT_URL = "/api/pagamentos/mercadopago/conectar";

const RESULT_MESSAGES: Record<string, { tone: "default" | "destructive"; text: string }> = {
  conectado: { tone: "default", text: "Conta Mercado Pago conectada. Escolha abaixo o que oferecer no cardápio." },
  cancelado: { tone: "destructive", text: "A conexão foi cancelada no Mercado Pago." },
  erro: { tone: "destructive", text: "Não foi possível conectar a conta. Tente de novo." },
  indisponivel: { tone: "destructive", text: "Pagamento online não está liberado para esta loja." },
};

function Toggle({ name, label, defaultChecked }: { name: string; label: string; defaultChecked: boolean }) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <Switch id={id} name={name} defaultChecked={defaultChecked} />
      <FieldLabel htmlFor={id} className="font-normal">
        {label}
      </FieldLabel>
    </Field>
  );
}

/** Conexão da conta Mercado Pago da loja e escolha de Pix/cartão pelo site. O dinheiro cai direto na conta da loja. */
export function OnlinePaymentSettings({ account }: { account: OnlinePaymentAccount }) {
  const result = useSearchParams().get("mercadopago");
  const [state, formAction, pending] = useActionState(savePaymentMethodsAction, idleState);
  const [disconnecting, startDisconnect] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const notice = result ? RESULT_MESSAGES[result] : undefined;

  return (
    <div className="flex max-w-xl flex-col gap-4">
      {notice && (
        <Alert variant={notice.tone} data-testid="mercadopago-result">
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      )}
      {!account ? (
        <>
          <p className="text-sm text-muted-foreground">
            Conecte a conta Mercado Pago da loja para receber Pix e cartão pelo cardápio. O pedido só chega aqui depois de pago, e o
            dinheiro vai direto para a sua conta (com as taxas do Mercado Pago).
          </p>
          <Button asChild className="self-start">
            <a href={CONNECT_URL}>Conectar Mercado Pago</a>
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{account.label}</span>
            {account.status === "active" ? <Badge>Conectada</Badge> : <Badge variant="destructive">Precisa reconectar</Badge>}
          </div>
          {account.status === "needs_reconnect" && (
            <Alert variant="destructive">
              <AlertDescription className="flex flex-col gap-2">
                O Mercado Pago recusou o acesso. Enquanto não reconectar, o cardápio não oferece pagamento online.
                <Button asChild size="sm" className="self-start">
                  <a href={CONNECT_URL}>Reconectar</a>
                </Button>
              </AlertDescription>
            </Alert>
          )}
          <ActionForm action={formAction} pending={pending} className="flex flex-col gap-4">
            <FieldGroup className="gap-3">
              <Toggle name="pixOnline" label="Pix pelo site (QR Code; substitui a chave Pix manual)" defaultChecked={account.pixEnabled} />
              <Toggle name="cardOnline" label="Cartão de crédito pelo site" defaultChecked={account.cardEnabled} />
            </FieldGroup>
            <div className="flex flex-col gap-2">
              <SubmitButton className="self-start">Salvar pagamento online</SubmitButton>
              <FormMessage state={state} />
            </div>
          </ActionForm>
          <Button type="button" variant="outline" className="self-start" onClick={() => setConfirmOpen(true)} disabled={disconnecting}>
            Desconectar conta
          </Button>
          <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Desconectar o Mercado Pago?</DialogTitle>
                <DialogDescription>
                  O cardápio deixa de oferecer Pix e cartão pelo site. Pedidos já pagos continuam pagos; para estornar um deles depois,
                  conecte a conta de novo.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose asChild>
                  <Button type="button" variant="outline">
                    Voltar
                  </Button>
                </DialogClose>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={disconnecting}
                  onClick={() =>
                    startDisconnect(async () => {
                      const outcome = await runPanelAction(() => disconnectPaymentAccountAction());
                      if (outcome.status === "success") setConfirmOpen(false);
                    })
                  }
                >
                  Desconectar
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
