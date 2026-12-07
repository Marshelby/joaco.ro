"use client";

import { MessageCircle, ShoppingCart } from "lucide-react";
import type { MouseEvent } from "react";

import { CartPromotionSelections } from "@/components/cart/cart-promotion-selections";
import { CartLineItem } from "@/components/cart/cart-line-item";
import { mensajeContratoAntiguo, useCart } from "@/components/cart/cart-provider";
import { CartSummary } from "@/components/cart/cart-summary";
import { Button } from "@/components/ui/button";
import { PublicLink } from "@/components/navigation/public-navigation-feedback";
import { promotionCheckoutEnabled } from "@/config/promotion-checkout";
import { ROUTES } from "@/config/routes";

export function CartPageContent() {
  const { items, numeroItems, promociones, cotizacionMixta, ahorroPromocional, totalEstimado, isHydrated, vaciar, salidaAntiguaBloqueada, errorAlmacenamiento, obtenerRevisionCheckout, obtenerItemsParaSalidaAntigua } = useCart();

  if (!isHydrated) return <p className="text-sm text-muted-foreground">Cargando tu pedido…</p>;

  if (numeroItems === 0 && !errorAlmacenamiento) {
    return (
      <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center sm:p-12">
        <ShoppingCart className="mx-auto size-7 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-4 text-2xl font-semibold tracking-tight text-foreground">Tu carrito está vacío</h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Agrega productos del catálogo para comenzar.</p>
        <Button render={<PublicLink href={ROUTES.catalog} />} className="mt-6">Ver catálogo</Button>
      </section>
    );
  }

  function revisarSalida(event: MouseEvent<HTMLAnchorElement>) {
    if (obtenerItemsParaSalidaAntigua() === null) event.preventDefault();
  }

  const puedeContinuarWeb = !errorAlmacenamiento && (!promociones.length || promotionCheckoutEnabled);

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
      <section className="min-w-0">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Tu pedido</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">Revisa los productos antes de continuar.</p>

        <div className="mt-5 divide-y divide-border rounded-2xl border border-border bg-card">
          {items.map((item) => <CartLineItem key={`${item.productoId}:${item.presentacionId}`} item={item} />)}
          <CartPromotionSelections />
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <Button render={<PublicLink href={ROUTES.catalog} />} variant="outline">Seguir viendo productos</Button>
          <Button type="button" variant="ghost" onClick={vaciar}>Vaciar pedido</Button>
        </div>
      </section>

      <aside className="rounded-2xl border border-border bg-card p-5 sm:p-6 lg:sticky lg:top-6">
        <h2 className="text-lg font-semibold text-foreground">Resumen</h2>
        {promociones.length && !cotizacionMixta ? <p role="status">El total estimado está pendiente. Revisa las promociones de tu carrito.</p> : <CartSummary subtotal={cotizacionMixta?.subtotal ?? totalEstimado} ahorro={cotizacionMixta ? ahorroPromocional : undefined} className="mt-5" />}
        {!puedeContinuarWeb ? <p role="status" className="mt-5 text-sm">{errorAlmacenamiento ? "No pudimos acceder al carrito guardado. Los cambios siguen en esta pestaña." : mensajeContratoAntiguo}</p> : <>
          <div className="mt-5 space-y-3" role="group" aria-label="Cómo continuar tu pedido">
            <p className="text-sm font-medium text-foreground">Elige cómo continuar</p>
            {!salidaAntiguaBloqueada ? <div className="rounded-xl border border-primary/15 bg-primary/5 p-3">
              <Button render={<PublicLink href={ROUTES.cartWhatsapp} onClick={revisarSalida} />} aria-describedby="whatsapp-descripcion" size="lg" className="w-full bg-[#167647] text-white hover:bg-[#115c37]"><MessageCircle aria-hidden="true" />Pedir por WhatsApp</Button>
              <p id="whatsapp-descripcion" className="mt-2 text-center text-xs leading-5 text-muted-foreground">Completa tus datos y registra la solicitud antes de coordinar por WhatsApp.</p>
            </div> : null}
            <Button render={<PublicLink href={ROUTES.checkout} onClick={(event) => {
              if (obtenerRevisionCheckout() === null) event.preventDefault();
            }} />} className="min-h-11 w-full">Realizar pedido por la web</Button>
          </div>
          <p className="mt-2 text-center text-xs text-muted-foreground">Revisa tus datos antes de confirmar.</p>
        </>}
      </aside>
    </div>
  );
}
