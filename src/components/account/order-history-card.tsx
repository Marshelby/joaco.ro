import { CalendarDays, Package, Truck } from "lucide-react";

import { CustomerOrderStatusBadge } from "@/components/account/customer-order-status-badge";
import { PreparationStatusBadge } from "@/components/order/preparation-status-badge";
import { OrderRepeatAction } from "@/components/account/order-repeat-action";
import { OrderProductImage } from "@/components/account/order-product-image";
import { OrderPromotionRow } from "@/components/account/order-promotion-row";
import { OrderDetailDialog } from "@/components/account/order-detail-dialog";
import { formatCLP, formatDateCL } from "@/lib/formatters";
import { formatFechaEntregaCorta } from "@/lib/delivery-date";
import type { PedidoCuentaListado } from "@/lib/account/pedidos";

export function OrderHistoryCard({ order }: { order: PedidoCuentaListado }) {
  const entregaDefinitiva = order.estado === "entregado" && order.regimenContable === "entrega_v1";
  const total = entregaDefinitiva ? order.totalVentaDefinitiva : order.totalVentaDefinitiva ?? order.totalFinal ?? order.total;
  const etiquetaTotal = entregaDefinitiva || order.totalVentaDefinitiva !== null
    || (order.regimenContable === "legado" && order.totalFinal !== null)
    ? "Total final"
    : order.regimenContable === "entrega_v1" ? "Total provisional" : "Total del pedido";

  return (
    <article id={`pedido-${order.id}`} className="overflow-hidden rounded-2xl border border-border bg-card shadow-sm transition-shadow hover:shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 bg-primary/[0.03] px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 className="break-words text-lg font-semibold tracking-tight text-foreground">{order.numeroPedido}</h2>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarDays className="size-3.5 shrink-0" aria-hidden="true" />{formatDateCL(order.fechaCreacion)}</p>
        </div>
        <div className="flex items-start gap-1">
          <div className="flex flex-wrap gap-1.5"><CustomerOrderStatusBadge estado={order.estado} />{order.preparacionEstado === "incompleta" ? <PreparationStatusBadge estado={order.preparacionEstado} /> : null}</div>
          <OrderRepeatAction pedidoId={order.id} numeroPedido={order.numeroPedido} estado={order.estado} />
        </div>
      </div>
      <div className="grid gap-4 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5">
        <div className="min-w-0 space-y-2">
          <div className="flex items-start gap-2.5">
            <Package className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-foreground">{order.cantidadLineas} {order.cantidadLineas === 1 ? "línea de compra" : "líneas de compra"}</p>
              {order.resumenProductos.length ? <ul className="mt-1 space-y-1 text-sm text-muted-foreground">
                {order.resumenProductos.map((item) => {
                  const definitivo = order.entregaPorItem[item.id]?.importe;
                  return <li key={item.id} className="flex items-center gap-3 py-1">
                    <OrderProductImage src={item.rutaImagen} />
                    <div className="min-w-0">
                      <p className="break-words font-medium text-foreground">{item.nombre}</p>
                      <p className="text-xs tabular-nums">{definitivo != null && definitivo !== item.subtotal
                        ? `${formatCLP(item.subtotal)} pactado · ${formatCLP(definitivo)} definitivo`
                        : formatCLP(item.subtotal)}</p>
                    </div>
                  </li>;
                })}
              </ul> : null}
            </div>
          </div>
          <p className="flex items-center gap-2.5 text-xs text-muted-foreground"><Truck className="size-4 shrink-0 text-primary" aria-hidden="true" />{order.fechaEntrega ? `Entrega: ${formatFechaEntregaCorta(order.fechaEntrega)}` : "Entrega por programar"}</p>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-border/70 pt-3 sm:gap-6 sm:border-0 sm:pt-0">
          <div className="sm:text-right">{total !== null && total !== order.total ? <p className="text-xs text-muted-foreground">Total pactado {formatCLP(order.total)}</p> : null}<p className="text-xs text-muted-foreground">{etiquetaTotal}</p><p className="mt-0.5 text-xl font-semibold tracking-tight text-foreground tabular-nums">{total === null ? "Sin registro" : formatCLP(total)}</p></div>
          <OrderDetailDialog pedidoId={order.id} numeroPedido={order.numeroPedido} />
        </div>
      </div>
      {order.promociones.length ? <ul className="grid gap-3 px-4 pb-4 sm:px-5">{order.promociones.map((pack) => <OrderPromotionRow key={pack.id} pack={pack} entrega={order.entregaPorItem} />)}</ul> : null}
    </article>
  );
}
