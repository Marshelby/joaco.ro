"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ShoppingCart } from "lucide-react";
import { usePathname } from "next/navigation";

import { useCartPreviewHandle } from "@/components/cart/cart-preview";
import { useCart } from "@/components/cart/cart-provider";
import { ROUTES } from "@/config/routes";
import { formatCLP } from "@/lib/formatters";

export function FloatingCartButton() {
  const pathname = usePathname();
  const handle = useCartPreviewHandle();
  const { isHydrated, numeroItems, totalEstimado, cotizacionMixta, promociones } = useCart();

  if (!isHydrated || numeroItems === 0 || pathname === ROUTES.cart || pathname === ROUTES.checkout) return null;

  const productLabel = promociones.length
    ? (numeroItems === 1 ? "línea" : "líneas")
    : (numeroItems === 1 ? "producto" : "productos");

  const subtotal = promociones.length ? cotizacionMixta?.subtotal : totalEstimado;

  return (
    <Dialog.Trigger handle={handle}
      aria-label={`Ver carrito, ${numeroItems} ${productLabel}${subtotal === undefined ? "" : `, total estimado ${formatCLP(subtotal)}`}`}
      className="box-border fixed right-4 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-40 inline-flex w-auto min-h-11 max-w-[min(18rem,calc(100%-2rem))] min-w-0 items-center gap-2 overflow-hidden rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-lg outline-none transition-[background-color,transform] duration-[var(--motion-fast)] ease-[var(--motion-ease-standard)] hover:bg-primary/90 focus-visible:ring-3 focus-visible:ring-ring/50 active:translate-y-px"
    >
      <ShoppingCart className="size-5 shrink-0" aria-hidden="true" />
      <span className="shrink-0">{numeroItems > 99 ? "99+" : numeroItems}</span>
      {subtotal !== undefined ? <>
        <span className="shrink-0" aria-hidden="true">·</span>
        <span className="min-w-0 max-w-full flex-1 truncate">{formatCLP(subtotal)}</span>
      </> : null}
    </Dialog.Trigger>
  );
}
