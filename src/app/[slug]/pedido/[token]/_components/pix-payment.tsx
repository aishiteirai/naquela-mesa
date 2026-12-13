"use client";

import { CopyIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatBRL } from "@/shared/money";

function remaining(expiresAt: string, now: number): string {
  const seconds = Math.max(0, Math.floor((new Date(expiresAt).getTime() - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function PixPayment({ pix }: { pix: { qrCode: string; qrCodeBase64: string | null; expiresAt: string; amountCents: number } }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(pix.qrCode);
      toast.success("Código Pix copiado.");
    } catch {
      toast.error("Não deu para copiar. Selecione o código e copie.");
    }
  }

  return (
    <div data-testid="pix-payment" className="flex flex-col items-center gap-3 text-center">
      <p className="font-semibold">Pague {formatBRL(pix.amountCents)} com Pix</p>
      {pix.qrCodeBase64 && (
        // eslint-disable-next-line @next/next/no-img-element -- QR Code vem em base64 do Mercado Pago.
        <img src={`data:image/png;base64,${pix.qrCodeBase64}`} alt="QR Code do Pix" width={220} height={220} className="rounded-lg bg-white p-2" />
      )}
      <p className="text-sm text-muted-foreground">Escaneie o QR Code no app do banco ou use o Pix copia e cola:</p>
      <code data-testid="pix-code" className="w-full break-all rounded-lg border bg-muted p-3 text-left text-xs select-all">
        {pix.qrCode}
      </code>
      <Button type="button" onClick={copy} className="w-full">
        <CopyIcon aria-hidden="true" /> Copiar código Pix
      </Button>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        Expira em <span data-testid="pix-countdown">{remaining(pix.expiresAt, now)}</span>. A confirmação aparece aqui sozinha.
      </p>
    </div>
  );
}
