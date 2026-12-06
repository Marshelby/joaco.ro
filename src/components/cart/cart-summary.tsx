import { cotizarCarritoMixto } from "@/lib/cart-promotions";
import { cotizarDespacho } from "@/lib/delivery-pricing";
import { formatCLP } from "@/lib/formatters";

export function CartSummary({ subtotal, ahorro, className }: { subtotal: number | bigint; ahorro?: bigint; className?: string }) {
  const cotizacion = typeof subtotal === "bigint" ? cotizarCarritoMixto(subtotal) : cotizarDespacho(subtotal);

  return (
    <div className={className}>
      <dl className="space-y-3 text-sm">
        <div className="flex items-center justify-between gap-2"><dt className="text-muted-foreground">Subtotal de mercancía</dt><dd className="min-w-0 text-right font-medium text-foreground wrap-anywhere">{formatCLP(cotizacion.subtotal)}</dd></div>
        {ahorro !== undefined && ahorro > BigInt(0) ? (
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 rounded-lg bg-[#fcf2db] px-3 py-2 text-[#684719]">
            <dt className="min-w-0">Ahorro promocional <span className="block text-xs">Ya incluido en los precios</span></dt>
            <dd className="min-w-0 font-semibold wrap-anywhere">{formatCLP(ahorro)}</dd>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2"><dt className="text-muted-foreground">Despacho</dt><dd className="min-w-0 text-right font-medium text-foreground wrap-anywhere">{cotizacion.costoEntrega > 0 ? formatCLP(cotizacion.costoEntrega) : "Gratis"}</dd></div>
        <div className="flex items-end justify-between gap-2 border-t border-border pt-4"><dt className="font-medium text-muted-foreground">Total estimado</dt><dd className="min-w-0 text-right wrap-anywhere"><strong className="text-2xl tracking-tight text-foreground">{formatCLP(cotizacion.totalEstimado)}</strong></dd></div>
      </dl>
      {!cotizacion.tieneDespachoGratis ? <p className="mt-4 rounded-lg bg-primary/10 px-3 py-2 text-sm leading-5 text-primary">Agrega {formatCLP(cotizacion.faltanteParaGratis)} más y obtén despacho gratis.</p> : null}
      <p className="mt-3 text-xs leading-5 text-muted-foreground">El total es referencial. Precio y disponibilidad se validarán antes de crear un pedido.</p>
    </div>
  );
}
