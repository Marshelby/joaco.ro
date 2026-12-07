import { ChevronDown, Package } from "lucide-react";

import { PromotionCover } from "@/components/promotions/promotion-cover";
import type { EntregaLineaCuenta, PromocionCuenta } from "@/lib/account/pedido-promociones";
import { formatCLP } from "@/lib/formatters";

import { OrderProductImage } from "./order-product-image";
import { orderProductFormat, orderProductQuantity } from "./order-product-format";

const formato = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });

export function OrderPromotionRow({ pack, entrega }: {
  pack: PromocionCuenta;
  entrega?: Readonly<Record<string, EntregaLineaCuenta>>;
}) {
  const importes = pack.componentes.map((item) => entrega?.[item.id]?.importe ?? null);
  const definitivo = importes.length > 0 && importes.every((importe): importe is number => importe !== null)
    ? importes.reduce<bigint>((suma, importe) => suma + BigInt(importe), BigInt(0))
    : null;
  const subtotal = BigInt(pack.subtotal);
  const fallback = <div className="flex aspect-video items-center justify-center bg-[#f7ecd3] text-[#684719]" aria-hidden="true"><Package className="size-7" /></div>;

  return (
    <li className="rounded-2xl border border-[#b28c4f] bg-linear-to-br from-[#fffdf6] to-[#fbf0db] p-3 text-[#574a38] shadow-sm sm:p-4">
      <div className="flex items-start gap-3">
        <div className="w-20 shrink-0 overflow-hidden rounded-lg border border-[#d6bd88] sm:w-28">
          {pack.portadaId ? <PromotionCover key={pack.portadaId} id={pack.portadaId} historica fallback={fallback} /> : fallback}
        </div>
        <div className="min-w-0">
          <p className="break-words font-semibold text-primary">{pack.nombre}</p>
          <p className="text-xs font-medium">{formato.format(pack.unidades)} {pack.unidades === 1 ? "pack" : "packs"}</p>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <div><dt>Original por pack</dt><dd><s>{formatCLP(BigInt(pack.originalPack))}</s></dd></div>
        <div><dt>Precio pactado por pack</dt><dd className="font-semibold text-primary">{formatCLP(BigInt(pack.precioPack))}</dd></div>
        <div><dt>Subtotal pactado</dt><dd className="font-semibold text-primary">{formatCLP(subtotal)}</dd></div>
        <div><dt>Ahorro pactado</dt><dd className="font-semibold">{formatCLP(BigInt(pack.ahorro))}</dd></div>
        {definitivo !== null && definitivo !== subtotal ? <div><dt>Subtotal definitivo</dt><dd className="font-semibold text-primary">{formatCLP(definitivo)}</dd></div> : null}
      </dl>
      <details className="group mt-3 border-t border-[#d6bd88] text-sm">
        <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 font-semibold text-[#684719] focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
          Productos incluidos
          <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <ul className="divide-y divide-[#d6bd88]/60">
          {pack.componentes.map((item) => {
            // La línea histórica ya incluye la cantidad de todos los packs.
            const format = (cantidad: number) => orderProductQuantity(cantidad, item.presentacion, item.unidad, item.modoCantidad);
            const formatoPack = orderProductFormat(item.presentacion, item.unidad, item.modoCantidad, item.contenidoPresentacion);
            const entregada = entrega?.[item.id]?.cantidad;
            return (
              <li key={item.id} className="flex items-center gap-3 py-2.5 last:pb-0">
                <OrderProductImage src={item.rutaImagen} />
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                  <p className="min-w-0 break-words font-medium text-[#47351d]">{item.nombre}</p>
                  <p className="text-sm font-semibold text-[#684719] tabular-nums">{format(item.cantidad)}</p>
                  {formatoPack ? <p className="w-full text-xs">{formatoPack}</p> : null}
                  {entregada != null && entregada !== item.cantidad ? (
                    <p className="w-full text-xs tabular-nums">Entregado {format(entregada)}</p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </details>
    </li>
  );
}
