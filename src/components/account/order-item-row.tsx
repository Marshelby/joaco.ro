import type { ItemPedidoCuenta } from "@/lib/account/pedidos";
import { formatCLP } from "@/lib/formatters";

import { OrderProductImage } from "./order-product-image";
import { orderProductFormat, orderProductQuantity } from "./order-product-format";

export function OrderItemRow({ item }: { item: ItemPedidoCuenta }) {
  const formatQuantity = (cantidad: number) => orderProductQuantity(
    cantidad,
    item.nombrePresentacionSnapshot,
    item.unidadSnapshot,
    item.modoCantidadSnapshot,
  );
  const formato = orderProductFormat(item.nombrePresentacionSnapshot, item.unidadSnapshot, item.modoCantidadSnapshot);
  const deliveredTone = item.cantidadEntregada === item.cantidad
    ? "bg-green-100 text-green-900"
    : "bg-orange-100 text-orange-900";

  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <OrderProductImage src={item.rutaImagen} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h3 className="min-w-0 break-words text-sm font-medium leading-5 text-foreground">{item.nombreProductoSnapshot}</h3>
          <p className="text-sm font-semibold text-foreground tabular-nums">{formatQuantity(item.cantidad)}</p>
        </div>
        {formato ? <p className="mt-0.5 text-xs text-muted-foreground">{formato}</p> : null}
        <p className="mt-1 text-sm tabular-nums">Subtotal pactado <strong>{formatCLP(item.subtotal)}</strong></p>
        {item.importeDefinitivo !== null && item.importeDefinitivo !== item.subtotal ? <p className="mt-1 text-sm tabular-nums">Subtotal definitivo <strong>{formatCLP(item.importeDefinitivo)}</strong></p> : null}
        {item.cantidadEntregada !== null ? (
          <p className="mt-1.5 text-xs font-medium tabular-nums">
            <span className={`inline-block rounded-md px-2 py-1 ${deliveredTone}`}>
              Entregado {formatQuantity(item.cantidadEntregada)}
            </span>
          </p>
        ) : null}
      </div>
    </li>
  );
}
