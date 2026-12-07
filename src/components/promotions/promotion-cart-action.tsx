"use client";

import { Check, LoaderCircle, ShoppingCart } from "lucide-react";
import { useId } from "react";

import { promotionResultMessage, usePromotionIncrease } from "@/components/cart/use-promotion-increase";
import { promotionCartEnabled } from "@/config/promotion-checkout";
import { versionPublicaId } from "@/lib/cart-promotions";

export function PromotionCartAction({ versionId }: { versionId?: string }) {
  const noteId = useId();
  const id = versionPublicaId.safeParse(versionId);
  const { increase, busy, disabled, isHydrated, errorAlmacenamiento, result } = usePromotionIncrease(id.success ? id.data : undefined, false);
  const added = result === "vigente";
  const note = !promotionCartEnabled ? "Disponible próximamente"
    : !id.success ? "Esta versión no está disponible para agregar."
    : !isHydrated ? "Cargando tu carrito…"
    : busy ? "Validando disponibilidad…"
    : result ? added ? "Agregaste un pack a tu carrito." : promotionResultMessage(result)
    : errorAlmacenamiento ? "No pudimos acceder al carrito guardado." : "";

  return (
    <div className="space-y-1.5">
      <button type="button" disabled={disabled} aria-disabled={busy || undefined} aria-busy={busy}
        aria-describedby={noteId} onClick={() => void increase()}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-primary px-3 py-2 text-center text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-primary/85 aria-disabled:cursor-wait"
      >
        {busy ? <LoaderCircle aria-hidden="true" className="size-4 shrink-0 motion-safe:animate-spin" />
          : added ? <Check aria-hidden="true" className="size-4 shrink-0" />
          : <ShoppingCart aria-hidden="true" className="size-4 shrink-0" />}
        Agregar al carrito
      </button>
      <p id={noteId} role="status" className={`min-h-5 text-center text-sm ${added && !busy ? "font-medium text-primary" : "text-muted-foreground"}`}>{note}</p>
    </div>
  );
}
