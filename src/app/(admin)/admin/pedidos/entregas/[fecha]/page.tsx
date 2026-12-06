import { DeliveryAttemptHistory } from "@/components/admin/delivery-attempt-history";
import { obtenerContabilidadRutas } from "@/lib/admin/rutas-contabilidad";
import { esResultadoEntrega } from "@/components/admin/delivery-result";
import { esFechaCalendario } from "@/lib/operational-date";
import type { Metadata } from "next";
import { JornadaCargaControl } from "@/components/admin/jornada-carga-control";
import { leerCargaJornada } from "@/lib/admin/cargas";
import { notFound } from "next/navigation";

import { obtenerPermisoTemporalPreparacion } from "@/lib/order-preparation";
import { DeliveryOrderCard } from "@/components/admin/delivery-order-card";
import { DeliveryProductsSummary } from "@/components/admin/delivery-products-summary";
import { EmptyState } from "@/components/feedback/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { formatFechaEntregaLarga } from "@/lib/delivery-date";
import { formatearCantidadConUnidadEntrega, obtenerDetalleEntregaAdmin } from "@/lib/admin/pedidos";
import { formatCLP } from "@/lib/formatters";
import { obtenerIdentidadActual } from "@/lib/account/identity";

export const metadata: Metadata = { title: "Jornada de entrega" };

export default async function AdminDeliveryDayPage({ params }: { params: Promise<{ fecha: string }> }) {
  const { fecha } = await params;
  if (!esFechaCalendario(fecha)) notFound();

  const [entrega, identidad, carga] = await Promise.all([obtenerDetalleEntregaAdmin(fecha), obtenerIdentidadActual(), leerCargaJornada(fecha, true)]);
  const resultados = entrega.pedidos.filter(pedido => esResultadoEntrega(pedido.estado));
  const contabilidad = resultados.length ? await obtenerContabilidadRutas(fecha, resultados.map(pedido => pedido.id)) : null;
  const permisoPreparacion = obtenerPermisoTemporalPreparacion(fecha);
  const tituloFecha = formatFechaEntregaLarga(fecha).toLocaleLowerCase("es-CL");
  const nombreEmisor = identidad?.rol === "admin" ? identidad.nombrePersonal : null;

  return (
    <div className="space-y-8">
      <PageHeader
        title={`Entregas del ${tituloFecha}`}
        description="Pedidos programados y evidencia de los intentos de esta jornada."
        actions={<ActionLink href="/admin/pedidos" variant="secondary">Volver a pedidos</ActionLink>}
      />

      <p className="text-sm text-muted-foreground">{permisoPreparacion.mensaje}</p>

      <JornadaCargaControl key={`${fecha}-${carga.version}`} fecha={fecha} carga={carga} habilitada={permisoPreparacion.permitida} />

      <DeliveryAttemptHistory fecha={fecha} />

      {entrega.pedidos.length === 0 ? (
        <EmptyState title="No hay pedidos con programación vigente para esta fecha" description="Los intentos registrados se consultan en el historial de la jornada." />
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3" aria-label="Resumen de jornada">
            <div className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Pedidos</p><p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{entrega.pedidos.length}</p></div>
            <div className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Total previsto</p><p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{formatCLP(entrega.total)}</p></div>
            <div className="rounded-xl border border-border bg-card p-4"><p className="text-sm text-muted-foreground">Clientes</p><p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">{entrega.cantidadClientes}</p></div>
          </section>

          <DeliveryProductsSummary productos={entrega.resumenProductos} />
          {entrega.resumenFaltantes.length > 0 ? <section className="rounded-xl border border-destructive/25 bg-card p-4"><h2 className="font-semibold text-foreground">Faltantes de la jornada</h2><ul className="mt-3 space-y-1 text-sm">{entrega.resumenFaltantes.map((item) => <li key={item.clave}>{[item.producto, item.presentacion].filter(Boolean).join(" · ")} — faltan {formatearCantidadConUnidadEntrega(item.cantidadTotal, item.unidad)}</li>)}</ul></section> : null}

          <section className="space-y-4" aria-labelledby="pedidos-jornada-title">
            <div><h2 id="pedidos-jornada-title" className="text-xl font-semibold tracking-tight text-foreground">Pedidos</h2><p className="mt-1 text-sm text-muted-foreground">Ordenados por creación; todavía no representa una ruta logística.</p></div>
            <ul className="space-y-3" aria-label="Pedidos de la jornada">
              {entrega.pedidos.map((pedido) => <DeliveryOrderCard key={pedido.id} pedido={pedido} nombreEmisor={nombreEmisor} contabilidad={contabilidad?.[pedido.id]} />)}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}
