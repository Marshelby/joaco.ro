import { PreparationOrderProducts } from "@/components/admin/preparation-order-products";
import { OrderDeliveryImage } from "@/components/admin/order-delivery-image";
import { fechaEntregaDefinitiva } from "@/lib/admin/guia-entrega";
import { DeliveryResult, esResultadoEntrega } from "@/components/admin/delivery-result";
import { RecycleOrderLink } from "@/components/admin/recycle-order-link";
import { RutasDetailLink } from "@/components/admin/rutas-detail-link";
import { DeliveryOrderResultDetails, presentarResultadoJornada } from "@/components/admin/delivery-order-result";
import { RutasContabilidadPedido } from "@/components/admin/rutas-contabilidad";
import type { ContabilidadRutaPedido } from "@/lib/admin/rutas-contabilidad";
import { DeliveryProductDetail, DeliveryOrderTotals } from "@/components/admin/delivery-product-detail";
import { DeliveryObservation } from "@/components/admin/delivery-observation";
import { obtenerPermisoTemporalPreparacion } from "@/lib/order-preparation";
import { OrderIdentity } from "@/components/admin/order-identity";
import { CheckCircle2, ChevronDown } from "lucide-react";

import { OrderOperationalAction } from "@/components/admin/order-operational-action";
import { PreparationItemControl } from "@/components/admin/preparation-item-control";
import { GuardadoPreparacionPedido, PreparationCompactItemControl } from "@/components/admin/preparation-compact-item-control";
import { PreparationStatusBadge } from "@/components/order/preparation-status-badge";
import { OrderStatusBadge } from "@/components/admin/order-status-badge";
import { CustomerQuickViewDialog } from "@/components/admin/customer-quick-view-dialog";
import { DeliveryContactActions } from "@/components/admin/delivery-contact-actions";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { type PedidoEntregaAdmin } from "@/lib/admin/pedidos";
import { formatCLP, formatDateTimeCL } from "@/lib/formatters";

function valoresRevision(valores: Record<string, unknown>) {
  const cantidad = valores.cantidad_preparada;
  const importe = valores.importe_linea_operativo;
  if ("estado" in valores) return `Estado: ${String(valores.estado)}`;
  return `${valores.confirmado_explicito ? "LISTO" : "PENDIENTE"} · Cantidad preparada: ${cantidad == null ? "sin confirmación" : String(cantidad)} · Importe operativo: ${typeof importe === "number" ? formatCLP(importe) : "sin confirmación"}`;
}

export function contarProductosPreparados(pedido: PedidoEntregaAdmin) {
  return pedido.items.filter(item => item.cantidadPreparada !== null && item.cantidadPreparada > 0 && item.cantidadPreparada >= item.cantidad).length;
}

export function DeliveryOrderCard({ pedido, nombreEmisor, operativa = false, numeroPreparacion, rutaMultiple = false, soloLecturaRuta = false, contabilidad, soloPreparacion = false }: { pedido: PedidoEntregaAdmin; nombreEmisor?: string | null; operativa?: boolean; numeroPreparacion?: number; rutaMultiple?: boolean; soloLecturaRuta?: boolean; contabilidad?: ContabilidadRutaPedido | null; soloPreparacion?: boolean }) {
  const permisoPreparacion = obtenerPermisoTemporalPreparacion(pedido.fechaEntrega);
  const requierePreparacion = pedido.estado === "confirmado" || pedido.estado === "preparando";
  const pendienteDeConfirmacion = pedido.estado === "recibido";
  const listoParaDespacho = pedido.estado === "listo_despacho";
  const telefonoEntrega = pedido.telefonoContactoEntregaSnapshot ?? pedido.telefonoClienteSnapshot;

  const compacta = numeroPreparacion !== undefined;
  const Contenedor = compacta ? "details" : "div";
  const ContenedorProductos = "details";
  const ControlProducto = compacta ? PreparationCompactItemControl : PreparationItemControl;
  const permiteEditar = (pedido.estado === "preparando" || (compacta && pedido.estado === "confirmado")) &&
    permisoPreparacion.permitida && !soloLecturaRuta;
  const vistaPreparacion = pedido.estado !== "en_reparto" && !pedido.contextoEntrega.salida;
  // El encabezado cuenta únicamente cantidades persistidas, sin depender de la confirmación final.
  const preparados = contarProductosPreparados(pedido);

  const estadoCantidad = !pedido.items.length || pedido.items.some(i => i.cantidadPreparada === null)
    ? "Sin preparar" : pedido.items.every(i => i.cantidadPreparada === 0) ? "Cero registrado" : preparados === pedido.items.length ? "Listo" : "Parcial";

  if (esResultadoEntrega(pedido.estado)) {
    const { datos, importe } = presentarResultadoJornada(pedido, contabilidad);
    return <li data-preparacion-pedido={pedido.id} id={`preparacion-${pedido.id}`} className="min-w-0 scroll-mt-24">
      <DeliveryResult vistaRuta={rutaMultiple} tipo={datos.tipo} cliente={pedido.nombreClienteSnapshot} numero={pedido.numeroPedido} parada={numeroPreparacion} importe={importe}>
        <DeliveryOrderResultDetails vistaRuta={rutaMultiple} pedido={pedido} datos={datos} contabilidad={contabilidad}>
          <div className="flex flex-wrap gap-2">
            {!soloPreparacion && <RecycleOrderLink pedidoId={pedido.id} />}
            {rutaMultiple ? <RutasDetailLink tipo="pedido" id={pedido.id}>Ver pedido</RutasDetailLink>
              : <ActionLink href={ROUTES.adminOrder(pedido.id)} variant="secondary">Ver pedido</ActionLink>}
            {rutaMultiple && fechaEntregaDefinitiva(pedido) && <OrderDeliveryImage pedidoId={pedido.id} />}
            {!soloPreparacion && pedido.clienteId && <CustomerQuickViewDialog clienteId={pedido.clienteId} nombre={pedido.nombreClienteSnapshot} />}
            {!soloPreparacion && <ActionLink href={`/admin/pedidos/detalle/${pedido.id}/historial`} variant="secondary">Ver historial</ActionLink>}
          </div>
          {!operativa && telefonoEntrega && <DeliveryContactActions telefono={telefonoEntrega} numeroPedido={pedido.numeroPedido} estado={pedido.estado} nombreEmisor={nombreEmisor} />}
        </DeliveryOrderResultDetails>
      </DeliveryResult>
    </li>;
  }

  if (soloPreparacion) return (
    <li data-preparacion-pedido={pedido.id} id={`preparacion-${pedido.id}`} className="scroll-mt-24 overflow-hidden rounded-xl border border-border bg-card">
      <details className="group/preparacion motion-safe:[&::details-content]:transition-[block-size,content-visibility] motion-safe:[&::details-content]:transition-discrete motion-safe:[&::details-content]:[interpolate-size:allow-keywords] motion-safe:[&::details-content]:overflow-clip motion-safe:[&::details-content]:[block-size:0] motion-safe:open:[&::details-content]:[block-size:auto]">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2 hover:bg-muted/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          <span aria-label={`Parada ${numeroPreparacion}`} className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">{numeroPreparacion}</span>
          <span className="min-w-0 flex-1">
            <span className="block break-words text-sm font-semibold">{pedido.nombreClienteSnapshot}</span>
            <span className="block text-xs text-muted-foreground">Pedido {pedido.numeroPedido}</span>
          </span>
          <OrderStatusBadge estado={pedido.estado} />
          <span className={`rounded-md px-2 py-1 text-xs font-semibold ${estadoCantidad === "Listo" ? "bg-emerald-100 text-emerald-900" : "bg-muted text-foreground"}`}>{estadoCantidad}</span>
          <ChevronDown className="size-4 shrink-0 motion-safe:transition-transform group-open/preparacion:rotate-180 sm:order-last" aria-hidden="true" />
          <span className="flex w-full items-center gap-2 text-xs text-muted-foreground sm:w-auto">
            <progress className="h-1.5 min-w-0 flex-1 accent-primary sm:w-24" aria-label={`Preparación de ${pedido.numeroPedido}`} max={Math.max(pedido.items.length, 1)} value={preparados} />
            <span>{preparados}/{pedido.items.length} preparados</span>
          </span>
        </summary>
        <div className="border-t border-border px-3">
          {pedido.items.length ? <GuardadoPreparacionPedido><ul className="divide-y divide-border">
            <PreparationOrderProducts pedido={pedido} renderItem={item => <PreparationCompactItemControl key={item.id} item={item} version={pedido.versionPreparacion} soloPreparacion soloLectura={!permiteEditar} />} />
          </ul></GuardadoPreparacionPedido> : <p className="py-3 text-sm text-muted-foreground">No hay productos registrados en este pedido.</p>}
          {pedido.contextoEntrega.disponible && pedido.contextoEntrega.observacion ? <p className="border-t border-border py-2 text-xs text-muted-foreground whitespace-pre-wrap break-words"><span className="font-semibold">Observación: </span>{pedido.contextoEntrega.observacion.texto}</p> : null}
        </div>
      </details>
    </li>
  );

  return (
    <li data-preparacion-pedido={pedido.id} className={compacta ? "overflow-hidden rounded-xl border border-border bg-card" : "rounded-xl border border-border bg-card p-4 sm:p-5"}>
      {/* El desplegable oculta el contenido sin desmontar los controles en edición. */}
      <Contenedor className={compacta ? "group/preparacion" : undefined}>
        {compacta ? <summary className="grid min-h-16 cursor-pointer list-none grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 px-3 py-3 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-inset focus-visible:ring-ring/50 md:grid-cols-[2rem_minmax(0,1fr)_auto_9rem_auto] [&::-webkit-details-marker]:hidden">
          <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">{numeroPreparacion}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold" title={pedido.nombreClienteSnapshot}>{pedido.nombreClienteSnapshot}</span>
            <span className="block truncate text-xs text-muted-foreground" title={pedido.nombreUbicacionSnapshot ?? undefined}>{pedido.nombreUbicacionSnapshot?.trim() || "Sin ubicación comercial registrada"}</span>
            <span className="block text-[11px] text-muted-foreground"><span className="sr-only">Pedido </span>{pedido.numeroPedido}</span>
          </span>
          <span className="col-start-2 flex flex-wrap gap-1 md:col-start-auto"><OrderStatusBadge estado={pedido.estado} />{rutaMultiple ? <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${estadoCantidad === "Listo" ? "bg-emerald-100 text-emerald-900" : "bg-muted text-foreground"}`}>{estadoCantidad === "Listo" && <CheckCircle2 className="size-4" aria-hidden="true" />}{estadoCantidad}</span> : <PreparationStatusBadge estado={pedido.preparacionEstado} />}</span>
          <span className="col-start-2 space-y-1 text-xs text-muted-foreground md:col-start-auto">
            <span className="block">{preparados} / {pedido.items.length} preparados</span>
            <progress className="block h-1.5 w-full accent-primary" aria-label={`Preparación de ${pedido.numeroPedido}`} max={Math.max(pedido.items.length, 1)} value={preparados} />
          </span>
          <ChevronDown className="col-start-3 row-start-1 size-4 text-muted-foreground motion-safe:transition-transform group-open/preparacion:rotate-180 md:col-start-5" aria-hidden="true" />
        </summary> : null}
        <div id={`preparacion-${pedido.id}`} className={compacta ? "scroll-mt-24 border-t border-border p-4 sm:p-5" : "scroll-mt-24"}>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] xl:grid-cols-[minmax(0,1.5fr)_minmax(10rem,1fr)_auto_auto] md:items-center md:gap-6">
            <div className="min-w-0">
              <OrderIdentity pedido={pedido} customerAction={pedido.clienteId ? <CustomerQuickViewDialog clienteId={pedido.clienteId} nombre={pedido.nombreClienteSnapshot} /> : undefined} />
              {pedido.destinatarioEntrega ? <p className="mt-3 break-words text-sm leading-6 text-muted-foreground">Destinatario: {pedido.destinatarioEntrega}</p> : null}
              {pedido.zonaEntrega ? <p className="mt-1 text-sm text-muted-foreground">Zona: {pedido.zonaEntrega}</p> : null}
            </div>
            {!compacta ? <><dl className="grid grid-cols-2 gap-3 text-sm sm:block">
              <div><dt className="text-muted-foreground">Creado</dt><dd className="mt-1 font-medium text-foreground">{formatDateTimeCL(pedido.fechaCreacion)}</dd></div>
              <div className="sm:mt-2"><dt className="text-muted-foreground">Total original</dt><dd className="mt-1 font-semibold text-foreground">{formatCLP(pedido.total)}</dd></div>
            </dl>
            <div className="flex flex-wrap gap-2"><OrderStatusBadge estado={pedido.estado} />{rutaMultiple ? <span className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold ${estadoCantidad === "Listo" ? "bg-emerald-100 text-emerald-900" : "bg-muted text-foreground"}`}>{estadoCantidad === "Listo" && <CheckCircle2 className="size-4" aria-hidden="true" />}{estadoCantidad}</span> : <PreparationStatusBadge estado={pedido.preparacionEstado} />}</div>
            <ActionLink href={ROUTES.adminOrder(pedido.id)} variant="quiet" aria-label={`Ver detalle completo del pedido ${pedido.numeroPedido}`}>Ver detalle completo</ActionLink></> : null}
          </div>

          <div className="mt-3 flex flex-wrap gap-2">{rutaMultiple ? <RutasDetailLink tipo="pedido" id={pedido.id}>Ver pedido</RutasDetailLink> : null}{contabilidad !== undefined ? (pedido.clienteId ? <RutasDetailLink tipo="cliente" id={pedido.clienteId}>Ver cliente</RutasDetailLink> : <span className="self-center text-xs text-muted-foreground">Cliente no disponible</span>) : <ActionLink href={`/admin/pedidos/detalle/${pedido.id}/historial`} variant="secondary">Ver historial</ActionLink>}</div>

          {!operativa && telefonoEntrega ? <div className="mt-3 border-t border-border pt-3"><DeliveryContactActions telefono={telefonoEntrega} numeroPedido={pedido.numeroPedido} estado={pedido.estado} nombreEmisor={nombreEmisor} /></div> : null}

          {!soloLecturaRuta && (requierePreparacion || pendienteDeConfirmacion || listoParaDespacho) ? (
            <div className="mt-4 border-t border-border pt-3">
              <p className="mb-3 text-sm text-muted-foreground">{permisoPreparacion.mensaje}</p>
              {pedido.estado === "confirmado" && !compacta ? <OrderOperationalAction pedidoId={pedido.id} estado={pedido.estado} contexto="preparacion" preparacionEstado={pedido.preparacionEstado} preparacionPermitida={permisoPreparacion.permitida} /> : null}
              {!rutaMultiple && requierePreparacion ? <p className="mt-2 text-sm text-muted-foreground">Guarda las cantidades cargadas, incluso cero. Confirma todos los pedidos desde «Productos de la ruta preparados» en Rutas.</p> : null}
              {!rutaMultiple && pendienteDeConfirmacion ? <p className="text-sm text-muted-foreground">Pendiente de confirmación</p> : null}
              {listoParaDespacho ? (
                <p className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-primary/10 px-3 text-sm font-semibold text-primary">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  Listo para despacho
                </p>
              ) : null}
            </div>
          ) : null}

          {operativa && !compacta ? <div className="mt-3 space-y-1 text-sm"><p>{pedido.items.filter((item) => item.confirmadoExplicito).length} de {pedido.items.length} productos confirmados</p><progress className="h-2 w-full accent-primary" aria-label={`Preparación de ${pedido.numeroPedido}`} max={Math.max(pedido.items.length, 1)} value={pedido.items.filter((item) => item.confirmadoExplicito).length} /></div> : null}
          {!compacta && pedido.importeOperativoPreparacion !== null ? <p className="mt-3 text-sm">Importe operativo provisional: {pedido.importeOperativoPreparacion !== null && pedido.importeOperativoPreparacion !== pedido.total ? <><s>{formatCLP(pedido.total)}</s>{" → "}</> : null}{formatCLP(pedido.importeOperativoPreparacion ?? pedido.totalFinal ?? pedido.total)}</p> : null}
          {!compacta && pedido.historialPreparacion.length > 0 ? <details className="mt-3 text-sm"><summary>Historial de preparación ({pedido.historialPreparacion.length})</summary><ol className="space-y-3 pt-3">{pedido.historialPreparacion.map((revision) => <li key={revision.version} className="break-words rounded border p-2"><p>Revisión {revision.version} · {formatDateTimeCL(revision.fecha)} · Responsable: {revision.actorNombre ?? "Responsable no registrado"}</p><p>Producto: {pedido.items.find((item) => item.id === revision.item_pedido_id)?.nombreProducto ?? "Cierre del pedido"}</p><p>{revision.motivo}</p><p>Anterior: {valoresRevision(revision.valores_anteriores)}</p><p>Nuevo: {valoresRevision(revision.valores_nuevos)}</p></li>)}</ol></details> : null}
          <DeliveryObservation contexto={pedido.contextoEntrega} />
          <ContenedorProductos className="group/productos mt-4 border-t border-border pt-3">
            {<summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-2 text-sm font-semibold text-primary outline-none transition-colors hover:bg-muted hover:text-primary/75 focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
              <span className="group-open/productos:hidden">Ver productos</span>
              <span className="hidden group-open/productos:inline">Ocultar productos</span>
              <ChevronDown className="size-4 shrink-0 motion-safe:transition-transform group-open/productos:rotate-180" aria-hidden="true" />
            </summary>}
            <div className="mt-3 min-w-0 rounded-lg bg-muted/50 p-3">
              <h4 className="text-sm font-semibold text-foreground">Productos</h4>
              {pedido.items.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No hay productos registrados en este pedido.</p> : (
                <GuardadoPreparacionPedido><ul className="mt-2 divide-y divide-border">
                  {vistaPreparacion ? <PreparationOrderProducts pedido={pedido} renderItem={item => permiteEditar ? (
                    <li key={item.id} className="list-none"><ul><ControlProducto item={item} version={pedido.versionPreparacion} /></ul></li>
                  ) : item.referencia ? (
                    <PreparationCompactItemControl key={item.id} item={item} version={pedido.versionPreparacion} soloPreparacion soloLectura />
                  ) : (
                    <DeliveryProductDetail key={item.id} item={item} contexto={pedido.contextoEntrega} />
                  )} /> : pedido.items.map(item => (
                    <DeliveryProductDetail key={item.id} item={item} contexto={pedido.contextoEntrega} />
                  ))}
                </ul></GuardadoPreparacionPedido>
              )}
              <DeliveryOrderTotals pedido={pedido} />
            </div>
          </ContenedorProductos>
        </div>
      </Contenedor>
      {contabilidad !== undefined && <RutasContabilidadPedido resumen={contabilidad} />}
    </li>
  );
}
