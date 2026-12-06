import type { ReactNode } from "react";
import { ChevronDown, Package } from "lucide-react";

import type { PromocionHistoricaPedido } from "@/lib/admin/pedido-promociones-historicas";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";
import { formatCLP } from "@/lib/formatters";

const cantidadPacks = new Intl.NumberFormat("es-CL");

type PromocionVisible = Omit<PromocionHistoricaPedido, "subtotal" | "precioPack" | "ahorro" | "componentes"> & {
  subtotal: string | bigint;
  precioPack: string | bigint;
  ahorro: string | bigint;
  componentes: (Omit<PromocionHistoricaPedido["componentes"][number], "referencia"> & {
    referencia: { modoCantidad: PromocionHistoricaPedido["componentes"][number]["referencia"]["modoCantidad"]; totalOriginal: string | bigint };
  })[];
};

type EncabezadoPromocion = Pick<PromocionVisible, "nombre" | "unidades" | "numeroVersion">;
type EncabezadoConImportes = Omit<PromocionVisible, "componentes">;

export function OrderHistoricalPromotionDisclosure({ promocion, estado, children }: {
  promocion: EncabezadoPromocion | EncabezadoConImportes;
  estado?: ReactNode;
  children: ReactNode;
}) {
  const importes = "precioPack" in promocion ? promocion : null;
  return (
    <details className="group/promocion rounded-lg border border-border bg-muted/25">
      <summary className="grid min-h-11 cursor-pointer list-none grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 rounded-lg p-3 focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <Package className="mt-0.5 size-4 text-primary" aria-hidden="true" />
        <span className="min-w-0">
          <span className="block text-sm font-semibold">{promocion.nombre}</span>
          <span className="block text-xs text-muted-foreground">
            {cantidadPacks.format(promocion.unidades)} {promocion.unidades === 1 ? "pack" : "packs"}{importes ? <> · {formatCLP(BigInt(importes.precioPack))} por pack · Versión {promocion.numeroVersion}</> : promocion.unidades === 1 ? " solicitado" : " solicitados"}
          </span>
          {importes && <span className="block text-xs font-medium text-primary">Ahorro {formatCLP(BigInt(importes.ahorro))}</span>}
          {estado}
        </span>
        <span className="flex items-center gap-1.5 text-sm font-semibold tabular-nums">
          {importes && <span><span className="sr-only">Subtotal promocional </span>{formatCLP(BigInt(importes.subtotal))}</span>}
          <ChevronDown className="size-4 shrink-0 group-open/promocion:rotate-180" aria-hidden="true" />
        </span>
      </summary>
      <ul className="divide-y divide-border border-t border-border px-3">{children}</ul>
    </details>
  );
}

export function OrderHistoricalPromotion({ promocion, cantidades }: {
  promocion: PromocionVisible;
  cantidades?: ReadonlyMap<string, { preparada: number | null; enviada: number | null }>;
}) {
  return (
    <OrderHistoricalPromotionDisclosure promocion={promocion}>
      {promocion.componentes.map((item) => {
        const cantidad = cantidades?.get(item.id);
        const formato = (valor: number) => formatearCantidadPreparacionEntrega(
          valor, item.nombrePresentacionSnapshot, item.unidadSnapshot, item.referencia.modoCantidad,
        );
        return <li key={item.id} className="grid min-w-0 gap-1.5 py-2.5 text-sm sm:grid-cols-[minmax(0,1fr)_auto]">
          <div>
            <p className="font-medium">{item.nombreProductoSnapshot}</p>
            <p className="text-xs text-muted-foreground">
              {item.nombrePresentacionSnapshot ?? "Presentación no registrada"} · {cantidad && "Solicitado: "}{formato(item.cantidad)}
            </p>
            {cantidad && <p className="text-xs text-muted-foreground">
              Preparado: {cantidad.preparada == null ? "Sin registro" : formato(cantidad.preparada)}
              {cantidad.enviada != null && <> · Enviado: {formato(cantidad.enviada)}</>}
            </p>}
            <p className="text-xs text-muted-foreground">Precio unitario original {formatCLP(item.precioFinalUnitarioSnapshot)}</p>
          </div>
          <div className="tabular-nums sm:text-right">
            <p className="text-xs text-muted-foreground">Original {formatCLP(BigInt(item.referencia.totalOriginal))}</p>
            <p className="font-medium">Asignado {formatCLP(item.totalLinea)}</p>
          </div>
        </li>;
      })}
    </OrderHistoricalPromotionDisclosure>
  );
}
