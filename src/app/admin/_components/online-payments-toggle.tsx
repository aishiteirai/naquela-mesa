"use client";

import { useActionState, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { idleState, type ActionState } from "@/app/_lib/action-state";
import { SubmitButton } from "@/app/_components/form-fields";
import { setOnlinePaymentsAction } from "@/app/admin/actions";

/** Liberação do pagamento online por loja (D12), com confirmação: muda o que o cardápio oferece na hora. */
export function OnlinePaymentsToggle({
  storeId,
  storeName,
  allowed,
  account,
}: {
  storeId: string;
  storeName: string;
  allowed: boolean;
  account: "active" | "needs_reconnect" | null;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction] = useActionState(async (prev: ActionState, form: FormData) => {
    const next = await setOnlinePaymentsAction(prev, form);
    if (next.status === "success") {
      toast.success(next.message);
      setOpen(false);
    }
    return next;
  }, idleState);

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {allowed ? <Badge>Liberado</Badge> : <Badge variant="outline">Desligado</Badge>}
      {allowed && account === "active" && <Badge variant="secondary">Conta conectada</Badge>}
      {allowed && account === "needs_reconnect" && <Badge variant="destructive">Reconectar</Badge>}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button type="button" size="sm" variant="outline">
            {allowed ? "Bloquear" : "Liberar"}
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{allowed ? "Bloquear" : "Liberar"} pagamento online de {storeName}?</DialogTitle>
            <DialogDescription>
              {allowed
                ? "O cardápio deixa de oferecer Pix e cartão pelo site na hora. A loja volta a receber só na entrega ou no balcão. Pedidos já pagos não mudam."
                : "A loja passa a ver a opção de conectar a conta Mercado Pago e oferecer Pix e cartão pelo site (com as taxas do Mercado Pago)."}
            </DialogDescription>
          </DialogHeader>
          <form action={formAction}>
            <input type="hidden" name="storeId" value={storeId} />
            <input type="hidden" name="allowed" value={allowed ? "0" : "1"} />
            {state.status === "error" && <p className="mb-2 text-sm text-destructive">{state.message}</p>}
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline">
                  Voltar
                </Button>
              </DialogClose>
              <SubmitButton variant={allowed ? "destructive" : "default"} pendingText="Salvando...">
                {allowed ? "Bloquear" : "Liberar"}
              </SubmitButton>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
