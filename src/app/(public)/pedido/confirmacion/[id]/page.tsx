import type { Metadata } from "next";
import Image from "next/image";
import { notFound } from "next/navigation";
import { CalendarDays, Check, ExternalLink, MapPin, PackageCheck, ShoppingBag, Truck, type LucideIcon } from "lucide-react";

import { OrderPromotionRow } from "@/components/account/order-promotion-row";
import { OrderItemRow } from "@/components/account/order-item-row";
import { OrderStatusBadge } from "@/components/admin/order-status-badge";
import { Container } from "@/components/layout/container";
import { CatalogImage } from "@/components/media/catalog-image";
import { OrderConfirmationSuccess } from "@/components/order/order-confirmation-success";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import type { EstadoPedidoAdmin } from "@/lib/admin/pedidos";
import { formatFechaEntregaLarga } from "@/lib/delivery-date";
import { formatCLP, formatDateTimeCL } from "@/lib/formatters";
import { getGoogleMapsLocationUrl } from "@/lib/maps";
import { formatearMetodosPagoPrevistos } from "@/lib/payment-intent";
import { obtenerPedidoCuenta } from "@/lib/account/pedidos";
import { versionPublicaId } from "@/lib/cart-promotions";

export const metadata: Metadata = { title: "Estado del pedido" };

const ESTADOS_CONFIRMADOS = new Set<EstadoPedidoAdmin>(["confirmado", "programado", "preparando", "listo_despacho", "en_reparto", "entregado"]);
const ESTADOS_EN_CAMINO = new Set<EstadoPedidoAdmin>(["listo_despacho", "en_reparto", "entregado"]);

const RESULTADOS_ENTREGA = {
  cancelado: { titulo: "Pedido cancelado", descripcion: "Tu pedido figura como cancelado." },
  entregado: { titulo: "Pedido entregado", descripcion: "La entrega de tu pedido está registrada como completada." },
  entrega_fallida: { titulo: "Entrega fallida", descripcion: "La entrega de tu pedido figura como fallida." },
};

const ESTADOS_EN_CURSO: Partial<Record<EstadoPedidoAdmin, { titulo: string; descripcion: string }>> = {
  en_revision: { titulo: "Pedido en revisión", descripcion: "Nuestro equipo está revisando tu pedido." },
  confirmado: { titulo: "Pedido confirmado", descripcion: "Tu pedido ya está confirmado." },
  programado: { titulo: "Pedido programado", descripcion: "Tu pedido está programado para entrega." },
  preparando: { titulo: "Pedido en preparación", descripcion: "Estamos preparando los productos de tu pedido." },
  listo_despacho: { titulo: "Pedido listo para despacho", descripcion: "Tu pedido está listo para salir a reparto." },
  en_reparto: { titulo: "Pedido en reparto", descripcion: "Tu pedido está en reparto." },
};

function ProgressStep({ icon: Icon, title, description, complete, current }: { icon: LucideIcon; title: string; description: string; complete: boolean; current: boolean }) {
  return <li className="relative grid grid-cols-[2.25rem_minmax(0,1fr)] gap-3 sm:grid-cols-[2.5rem_minmax(0,1fr)] sm:gap-4"><div className={`relative z-10 flex size-9 items-center justify-center rounded-full sm:size-10 ${complete ? "bg-primary text-primary-foreground" : current ? "border-2 border-primary bg-card text-primary" : "bg-muted text-muted-foreground"}`}>{complete ? <Check className="size-4" strokeWidth={2.5} aria-hidden="true" /> : <Icon className="size-4" aria-hidden="true" />}</div><div className="pb-7 last:pb-0"><p className={`text-sm font-semibold ${current || complete ? "text-foreground" : "text-muted-foreground"}`}>{title}</p><p className="mt-1 max-w-lg text-sm leading-6 text-muted-foreground">{description}</p></div></li>;
}

export default async function OrderConfirmationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ nuevo?: string; carrito?: string }> }) {
  const { id } = await params;
  const { nuevo, carrito } = await searchParams;
  const pedidoId = id.toLowerCase();
  if (!versionPublicaId.safeParse(pedidoId).success) notFound();
  const pedido = await obtenerPedidoCuenta(pedidoId);
  if (!pedido) notFound();

  const pagoPrevisto = formatearMetodosPagoPrevistos(pedido.metodosPagoPrevistos) ?? "No registrado";
  const direccion = [pedido.direccionSnapshot, pedido.comunaSnapshot, pedido.regionSnapshot].filter(Boolean).join(", ");
  const mapsUrl = getGoogleMapsLocationUrl(pedido.latitudEntrega, pedido.longitudEntrega);
  const definitivo = pedido.totalVentaDefinitiva ?? (pedido.regimenContable === "legado" ? pedido.totalFinal : null);
  const confirmado = ESTADOS_CONFIRMADOS.has(pedido.estado);
  const enCamino = ESTADOS_EN_CAMINO.has(pedido.estado);
  const finalizado = pedido.estado === "cancelado" || pedido.estado === "entregado" || pedido.estado === "entrega_fallida"
    ? RESULTADOS_ENTREGA[pedido.estado] : null;
  const mensaje = finalizado ?? ESTADOS_EN_CURSO[pedido.estado] ?? {
    titulo: "¡Pedido recibido!", descripcion: "Ya recibimos tu pedido. Nuestro equipo lo revisará.",
  };
  const imagenesDestacadas = pedido.items.filter((item) => item.rutaImagen).slice(0, 2);

  return <Container className="py-6 sm:py-10 lg:py-14"><main className="mx-auto max-w-5xl">
    <section className="relative overflow-hidden rounded-3xl bg-secondary px-5 pt-8 sm:px-10 sm:pt-11 lg:min-h-[25rem] lg:px-14 lg:py-11"><div className="relative z-10 max-w-xl">{!finalizado ? <OrderConfirmationSuccess pedidoId={id} reproducirSonido={nuevo === "1" && pedido.estado === "recibido"} /> : null}<p className="mt-5 text-sm font-semibold text-primary">Estado del pedido</p><h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{mensaje.titulo}</h1><div className="mt-3 flex flex-wrap items-center gap-2.5"><OrderStatusBadge estado={pedido.estado} /><p className="text-base font-semibold tracking-tight text-foreground">{pedido.numeroPedido}</p></div><p className="mt-4 max-w-md text-sm leading-6 text-muted-foreground sm:text-base">{mensaje.descripcion}</p></div><div className="relative z-0 -mx-5 mt-1 h-48 sm:-mx-10 sm:h-60 lg:absolute lg:inset-y-0 lg:-right-7 lg:mx-0 lg:mt-0 lg:h-auto lg:w-[58%]" aria-hidden="true"><Image src="/images/hero/pedidos.webp" alt="" fill priority sizes="(max-width: 639px) 100vw, (max-width: 1023px) 100vw, 580px" className="object-contain object-bottom sm:object-[center_72%] lg:object-right-bottom" /></div></section>

    {carrito === "pendiente" ? <p role="status" className="mt-4 rounded-xl border border-border bg-card p-4 text-sm">Recibimos tu pedido. El carrito guardado sigue pendiente de actualizar en esta pestaña.</p> : null}

    <section className="mt-6 rounded-3xl border border-primary/15 bg-card p-5 shadow-[0_8px_30px_-22px_color-mix(in_oklch,var(--primary)_50%,transparent)] sm:p-7" aria-labelledby="entrega-title"><div className="flex gap-4"><div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground"><CalendarDays className="size-5" aria-hidden="true" /></div><div className="min-w-0"><p className="text-sm font-medium text-muted-foreground">{finalizado ? "Resultado de la entrega" : "Fecha de entrega prevista"}</p><h2 id="entrega-title" className="mt-1 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">{finalizado?.titulo ?? (pedido.fechaEntrega ? formatFechaEntregaLarga(pedido.fechaEntrega) : "Fecha por confirmar")}</h2>{pedido.zonaEntrega ? <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-foreground"><MapPin className="size-4 text-primary" aria-hidden="true" />Zona {pedido.zonaEntrega}</p> : null}{finalizado && pedido.fechaEntrega ? <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">Fecha registrada en el pedido · {formatFechaEntregaLarga(pedido.fechaEntrega)}</p> : null}</div></div></section>

    {!finalizado ? <section className="mt-10 grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,0.8fr)] lg:gap-14" aria-labelledby="progreso-title"><div><p className="text-sm font-semibold text-primary">Tu compra está en buenas manos</p><h2 id="progreso-title" className="mt-2 text-2xl font-semibold tracking-tight text-foreground">¿Qué pasa ahora?</h2><ol className="relative mt-7 before:absolute before:bottom-5 before:left-[1.1rem] before:top-5 before:w-px before:bg-border sm:before:left-5"><ProgressStep icon={PackageCheck} title="Pedido recibido" description="Ya recibimos tu solicitud." complete={confirmado} current={!confirmado} /><ProgressStep icon={ShoppingBag} title="Confirmamos tu pedido" description={confirmado ? "Tu pedido ya está confirmado." : "Revisaremos la disponibilidad de los productos."} complete={enCamino} current={!enCamino && confirmado} /><ProgressStep icon={Truck} title="Lo llevamos hasta ti" description={pedido.estado === "en_reparto" ? "Tu pedido ya está en reparto." : "La entrega se realizará en la dirección indicada."} complete={pedido.estado === "entregado"} current={enCamino && pedido.estado !== "entregado"} /></ol></div><aside className="self-start rounded-3xl bg-primary px-6 py-7 text-primary-foreground sm:px-8 sm:py-9"><p className="text-sm font-semibold text-primary-foreground/75">Hidro Leufú</p><p className="mt-3 text-2xl font-semibold leading-tight tracking-tight">La feria, directo a tu puerta.</p><p className="mt-4 text-sm leading-6 text-primary-foreground/80">Nosotros nos encargamos de seleccionar, preparar y llevar tu pedido.</p>{imagenesDestacadas.length > 0 ? <div className="mt-6 flex -space-x-3" aria-hidden="true">{imagenesDestacadas.map((item) => <div key={item.id} className="relative size-16 overflow-hidden rounded-2xl border-2 border-primary bg-card"><CatalogImage image={{ src: item.rutaImagen!, alt: "", fit: "contain" }} fallback="fresh-produce" sizes="64px" /></div>)}</div> : null}</aside></section> : null}

    <section className="mt-10 border-y border-border py-6 sm:flex sm:items-center sm:justify-between sm:gap-6" aria-label="Acciones del pedido"><div><h2 className="font-semibold text-foreground">¿Necesitas revisar algo?</h2><p className="mt-1 text-sm text-muted-foreground">Puedes consultar el estado y detalle de tu pedido cuando quieras.</p></div><div className="mt-5 grid gap-3 sm:mt-0 sm:flex sm:shrink-0"><ActionLink href={ROUTES.accountOrders} className="w-full sm:w-auto">Ver mis pedidos</ActionLink><ActionLink href={ROUTES.catalog} variant="secondary" className="w-full sm:w-auto">Seguir comprando</ActionLink></div></section>

    <section className="mt-10" aria-labelledby="detalle-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-primary">Información de compra</p>
          <h2 id="detalle-title" className="mt-1 text-2xl font-semibold tracking-tight text-foreground">Detalle del pedido</h2>
        </div>
        <p className="text-sm font-medium text-muted-foreground">{pedido.numeroPedido}</p>
      </div>
      <div className="mt-6 grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]">
        <section aria-labelledby="productos-title">
          <h3 id="productos-title" className="font-semibold text-foreground">Productos</h3>
          <ul className="mt-3 space-y-3">
            {pedido.items.map((item) => <OrderItemRow key={item.id} item={item} />)}
            {pedido.promociones.map((pack) => <OrderPromotionRow key={pack.id} pack={pack} entrega={pedido.entregaPorItem} />)}
          </ul>
        </section>
        <div className="space-y-7">
          <section aria-labelledby="resumen-title">
            <h3 id="resumen-title" className="font-semibold text-foreground">Resumen</h3>
            <dl className="mt-3 space-y-3 text-sm">
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Subtotal</dt><dd className="font-medium text-foreground">{formatCLP(pedido.subtotal)}</dd></div>
              <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Despacho</dt><dd className="font-medium text-foreground">{pedido.costoEntrega > 0 ? formatCLP(pedido.costoEntrega) : "Gratis"}</dd></div>
              {pedido.descuento > 0 ? <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Descuento</dt><dd className="font-medium text-foreground">−{formatCLP(pedido.descuento)}</dd></div> : null}
              <div className="flex items-end justify-between gap-4 border-t border-border pt-4">
                <dt className="font-semibold text-foreground">{definitivo !== null && definitivo !== pedido.total ? "Total pactado" : "Total"}</dt>
                <dd className="text-xl font-semibold tracking-tight text-primary">{formatCLP(pedido.total)}</dd>
              </div>
              {definitivo !== null && definitivo !== pedido.total ? <div className="flex justify-between gap-4"><dt className="font-semibold">Total final</dt><dd className="font-semibold">{formatCLP(definitivo)}</dd></div> : null}
            </dl>
          </section>
          <section className="border-t border-border pt-6" aria-labelledby="entrega-detalle-title">
            <h3 id="entrega-detalle-title" className="font-semibold text-foreground">Entrega y pago</h3>
            <dl className="mt-3 space-y-4 text-sm">
              <div><dt className="text-muted-foreground">Fecha de creación</dt><dd className="mt-1 font-medium text-foreground">{formatDateTimeCL(pedido.fechaCreacion)}</dd></div>
              <div><dt className="text-muted-foreground">Pago previsto</dt><dd className="mt-1 font-medium text-foreground">{pagoPrevisto}</dd></div>
              {pedido.destinatarioEntrega ? <div><dt className="text-muted-foreground">Destinatario</dt><dd className="mt-1 font-medium text-foreground">{pedido.destinatarioEntrega}</dd></div> : null}
              {direccion ? <div><dt className="text-muted-foreground">Dirección de entrega</dt><dd className="mt-1 leading-6 text-foreground">{direccion}</dd></div> : null}
              {pedido.zonaEntrega ? <div><dt className="text-muted-foreground">Zona</dt><dd className="mt-1 text-foreground">{pedido.zonaEntrega}</dd></div> : null}
            </dl>
            {mapsUrl ? <a href={mapsUrl} target="_blank" rel="noopener noreferrer" className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-primary underline underline-offset-4"><ExternalLink className="size-4" aria-hidden="true" />Ver ubicación</a> : null}
          </section>
        </div>
      </div>
    </section>
  </main></Container>;
}
