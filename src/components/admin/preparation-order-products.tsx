import type { ReactNode } from "react";
import type { ItemPreparacionPedidoAdmin, PedidoEntregaAdmin } from "@/lib/admin/pedidos";
import { OrderHistoricalPromotionDisclosure } from "./order-historical-promotions";

export function PreparationOrderProducts({ pedido, renderItem }: {
  pedido: PedidoEntregaAdmin;
  renderItem: (item: ItemPreparacionPedidoAdmin) => ReactNode;
}) {
  const normales = pedido.productosPreparacion?.normales ?? pedido.items;
  return <>
    {normales.map(renderItem)}
    {pedido.productosPreparacion?.promociones.map(promocion => {
      const items = promocion.componentes;
      const registrados = items.filter(item => item.cantidadPreparada !== null).length;
      const confirmados = items.filter(item => item.confirmadoExplicito).length;
      const estado = registrados === 0 ? "Sin preparar"
        : registrados < items.length ? "En preparación"
        : items.every(item => item.cantidadPreparada === item.cantidad) ? "Completa"
        : items.every(item => item.cantidadPreparada === 0) ? "Cero registrado"
        : "Parcial";
      return <li key={promocion.id} className="py-2">
        <OrderHistoricalPromotionDisclosure promocion={promocion} estado={
          <span className="mt-1 block text-xs text-muted-foreground">
            {estado} · {registrados}/{items.length} componentes registrados · {confirmados}/{items.length} confirmados
          </span>
        }>
          {items.map(renderItem)}
        </OrderHistoricalPromotionDisclosure>
      </li>;
    })}
  </>;
}
