import type { ReactNode } from "react";

import { agruparProductosPedido, type PromocionHistoricaPedido } from "@/lib/admin/pedido-promociones-historicas";
import { OrderHistoricalPromotionDisclosure } from "./order-historical-promotions";

export type GrupoPromocionEntrega = Pick<PromocionHistoricaPedido, "id" | "versionId" | "numeroVersion" | "nombre" | "unidades">;
export type ReferenciaPromocionEntrega = { grupoId: string; versionId: string; componenteId: string };

export function OrderPromotionLines<Item extends { referencia?: ReferenciaPromocionEntrega | null }>({
  items, grupos, renderLinea, titulo, abierto,
}: {
  items: readonly Item[];
  grupos: readonly GrupoPromocionEntrega[];
  renderLinea: (item: Item) => ReactNode;
  titulo: string;
  abierto?: boolean;
}) {
  const { normales, promociones } = agruparProductosPedido(items, grupos);
  const total = normales.length + promociones.length;
  return <details open={abierto} className="rounded-xl border border-border bg-card px-2 sm:px-3">
    <summary className="min-h-11 cursor-pointer py-2.5 text-sm font-semibold text-primary">{titulo} · {total}</summary>
    <ul className="space-y-1.5 pb-2">
      {normales.map(renderLinea)}
      {promociones.map(promocion => <li key={promocion.id}>
        <OrderHistoricalPromotionDisclosure promocion={promocion}>
          {promocion.componentes.map(renderLinea)}
        </OrderHistoricalPromotionDisclosure>
      </li>)}
    </ul>
  </details>;
}
