import type { Metadata } from "next";
import { ChevronDown, Plus, Search, Tags } from "lucide-react";

import { tonoJornada } from "@/components/admin/jornada-colores";
import { EmptyState } from "@/components/feedback/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { PromotionOrderLink } from "@/components/admin/order-draft-provider";
import { ActionLink } from "@/components/ui/action-link";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { listarPromociones } from "@/lib/admin/promociones";
import { rutaPublicidad } from "@/lib/admin/publicidad-promociones/opciones";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

import { EstadoPromocion } from "./estado-promocion";
import { FotoProducto } from "./foto-producto";
import { PrecioPromocion } from "./precios-promocion";

export const metadata: Metadata = { title: "Promociones" };

const campo = "h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
type Promocion = Awaited<ReturnType<typeof listarPromociones>>["resultados"][number];

function ProductosPromocion({ componentes }: { componentes: Promocion["componentes"] }) {
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-muted/15">
      {componentes.map((componente) => (
        <li key={componente.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-2 px-2.5 py-2 text-sm sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,auto)]">
          <FotoProducto ruta={componente.productos?.ruta_imagen} />
          <div className="min-w-0 wrap-anywhere">
            <p className="font-medium">{componente.nombre_producto_snapshot}</p>
            <p className="text-xs text-muted-foreground">{componente.nombre_presentacion_snapshot}</p>
          </div>
          <span className="col-start-2 w-fit max-w-full rounded-md bg-muted px-2 py-1 text-xs font-semibold tabular-nums wrap-anywhere sm:col-start-auto sm:max-w-44">
            {formatearCantidadPreparacionEntrega(
              componente.cantidad,
              componente.nombre_presentacion_snapshot,
              componente.unidad_snapshot,
              componente.modo_cantidad_snapshot,
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

function TarjetaPromocion({ promocion }: { promocion: Promocion }) {
  const { id, revision, activa, publicada, version, nombre, componentes } = promocion;

  return (
    <article aria-labelledby={`promocion-${id}`} className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${activa ? tonoJornada.completado : tonoJornada.informativo}`}>
            {activa ? "Activa" : "Inactiva"}
          </span>
          {version ? (
            <span className="text-xs text-muted-foreground">
              Versión {version.numero} · {activa ? "Vigente" : publicada ? "Última publicada" : "Borrador"}
            </span>
          ) : <span className="text-xs text-muted-foreground">Sin versión</span>}
        </div>
        <h2 id={`promocion-${id}`} className="text-xl font-semibold tracking-tight wrap-anywhere">{nombre}</h2>
        {version?.descripcion?.trim() ? <p className="line-clamp-2 whitespace-pre-wrap text-sm text-muted-foreground wrap-anywhere">{version.descripcion}</p> : null}
      </header>

      <PrecioPromocion resumen={version?.resumen ?? null} />

      <div className="mt-auto space-y-2">
        <h3 className="text-sm font-semibold">Composición del pack</h3>
        {componentes.length ? (
          <>
            <ProductosPromocion componentes={componentes.slice(0, 3)} />
            {componentes.length > 3 ? (
              <details className="group space-y-2">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-2 text-sm font-medium text-primary focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                  Ver {componentes.length - 3} {componentes.length === 4 ? "componente más" : "componentes más"}
                  <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180" />
                </summary>
                <ProductosPromocion componentes={componentes.slice(3)} />
              </details>
            ) : null}
          </>
        ) : <p className="text-sm text-muted-foreground">Sin productos registrados.</p>}
      </div>

      <footer className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-3">
        {publicada ? (
          <EstadoPromocion id={id} versionId={publicada.id} revision={revision} numero={publicada.numero} nombre={nombre} activa={activa} />
        ) : <p className="text-sm text-muted-foreground">La activación requiere una versión publicada.</p>}
        <div className="flex flex-wrap gap-2">
          {publicada ? (
            <ActionLink href={rutaPublicidad(id, publicada.id)} variant="secondary">Generar imagen publicitaria</ActionLink>
          ) : null}
          {activa && publicada ? <PromotionOrderLink id={id} versionId={publicada.id} /> : null}
          <ActionLink href={ROUTES.adminPromotionDetail(id)} variant="quiet">Ver detalle</ActionLink>
          <ActionLink href={ROUTES.adminPromotionEdit(id)} variant="secondary">Editar promoción</ActionLink>
        </div>
      </footer>
    </article>
  );
}

export default async function PromocionesPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; estado?: string | string[] }>;
}) {
  const parametros = await searchParams;
  const busqueda = typeof parametros.q === "string" ? parametros.q.trim().slice(0, 120) : "";
  const estado = parametros.estado === "activas" || parametros.estado === "inactivas" ? parametros.estado : "todas";
  const { total, activas, inactivas, resultados } = await listarPromociones(busqueda, estado);
  const resumen = [
    { etiqueta: "Totales", cantidad: total },
    { etiqueta: "Activas", cantidad: activas },
    { etiqueta: "Inactivas", cantidad: inactivas },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Promociones"
        description="Consulta la composición, los precios y el estado de las promociones de Hidro Leufú."
        actions={<ActionLink href={ROUTES.adminPromotionNew} className="gap-2"><Plus aria-hidden="true" className="size-4" />Crear promoción</ActionLink>}
      />

      <dl aria-label="Resumen de promociones" className="grid grid-cols-3 gap-2 sm:gap-4">
        {resumen.map(({ etiqueta, cantidad }) => (
          <div key={etiqueta} className="min-w-0 rounded-xl border border-border bg-card px-2 py-3 text-center sm:px-4 sm:py-4 sm:text-left">
            <dt className="text-xs font-medium text-muted-foreground sm:text-sm">{etiqueta}</dt>
            <dd className="mt-1 text-xl font-semibold tabular-nums wrap-anywhere sm:text-3xl">{cantidad}</dd>
          </div>
        ))}
      </dl>

      <form
        key={`${estado}:${busqueda}`}
        method="get"
        action={ROUTES.adminPromotions}
        className="grid gap-3 rounded-xl border border-border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,0.45fr)] sm:p-4 xl:grid-cols-[minmax(0,1fr)_minmax(8rem,0.45fr)_auto] xl:items-end"
      >
        <div className="min-w-0 space-y-1">
          <label htmlFor="buscar-promociones" className="block text-sm font-medium">Buscar por nombre</label>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <input id="buscar-promociones" name="q" type="search" defaultValue={busqueda} maxLength={120} className={`${campo} pl-9`} />
          </div>
        </div>
        <div className="min-w-0 space-y-1">
          <label htmlFor="estado-promociones" className="block text-sm font-medium">Estado</label>
          <select id="estado-promociones" name="estado" defaultValue={estado} className={campo}>
            <option value="todas">Todas</option>
            <option value="activas">Activas</option>
            <option value="inactivas">Inactivas</option>
          </select>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-2 xl:col-span-1">
          <Button type="submit">Aplicar filtros</Button>
          {busqueda || estado !== "todas" ? <ActionLink href={ROUTES.adminPromotions} variant="quiet">Limpiar filtros</ActionLink> : null}
        </div>
        <p role="status" className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-3">
          {resultados.length} {resultados.length === 1 ? "promoción encontrada" : "promociones encontradas"}
        </p>
      </form>

      {resultados.length ? (
        <section aria-label="Promociones registradas" className="grid items-start gap-4 xl:grid-cols-2">
          {resultados.map((promocion) => <TarjetaPromocion key={promocion.id} promocion={promocion} />)}
        </section>
      ) : (
        <EmptyState
          icon={Tags}
          title={total ? "Sin coincidencias" : "Aún no hay promociones"}
          description={total ? "Prueba con otro nombre o estado." : "Las promociones registradas aparecerán aquí."}
        />
      )}
    </div>
  );
}
