import type { Metadata } from "next";
import { Search, Tags } from "lucide-react";

import { tonoJornada } from "@/components/admin/jornada-colores";
import { EmptyState } from "@/components/feedback/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/routes";
import { importesPromocion } from "@/lib/admin/promociones-modelo";
import { listarPromociones } from "@/lib/admin/promociones";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

import { EstadoPromocion } from "./estado-promocion";

export const metadata: Metadata = { title: "Promociones" };

const campo = "h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";
type Promocion = Awaited<ReturnType<typeof listarPromociones>>["resultados"][number];

function TarjetaPromocion({ promocion }: { promocion: Promocion }) {
  const { id, revision, activa, publicada, version, nombre, componentes } = promocion;
  const importes = importesPromocion(version?.resumen ?? null);

  return (
    <article aria-labelledby={`promocion-${id}`} className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 text-card-foreground sm:p-5">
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
        <p className="whitespace-pre-wrap text-sm leading-6 text-muted-foreground wrap-anywhere">{version?.descripcion?.trim() || "Sin descripción"}</p>
      </header>

      <div>
        <h3 className="text-sm font-semibold">Productos incluidos</h3>
        {componentes.length ? (
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
            {componentes.map((componente) => (
              <li key={componente.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3 py-2 text-sm">
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">{componente.nombre_producto_snapshot}</p>
                  <p className="text-xs text-muted-foreground">{componente.nombre_presentacion_snapshot}</p>
                </div>
                <span className="max-w-full rounded-md bg-muted px-2 py-1 text-xs font-semibold tabular-nums wrap-anywhere">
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
        ) : <p className="mt-2 text-sm text-muted-foreground">Sin productos registrados.</p>}
      </div>

      <dl className="mt-auto grid grid-cols-2 gap-2">
        {importes.map(({ etiqueta, valor, destacado }) => (
          <div key={etiqueta} className={`min-w-0 rounded-lg border border-border px-3 py-2 wrap-anywhere ${destacado ? "bg-primary/10" : "bg-muted/40"}`}>
            <dt className="text-xs font-medium text-muted-foreground">{etiqueta}</dt>
            <dd className="mt-1 text-sm font-semibold tabular-nums sm:text-base">{valor}</dd>
          </div>
        ))}
      </dl>

      <footer className="space-y-3 border-t border-border pt-4">
        {publicada ? (
          <EstadoPromocion id={id} versionId={publicada.id} revision={revision} numero={publicada.numero} nombre={nombre} activa={activa} />
        ) : <p className="text-sm text-muted-foreground">La activación requiere una versión publicada.</p>}
        <div className="flex flex-wrap gap-2">
          <ActionLink href={ROUTES.adminPromotionDetail(id)} variant="secondary">Ver detalle</ActionLink>
          <ActionLink href={ROUTES.adminPromotionEdit(id)} variant="quiet">Editar promoción</ActionLink>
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
        actions={<ActionLink href={ROUTES.adminPromotionNew}>Crear promoción</ActionLink>}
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
        <section aria-label="Promociones registradas" className="grid gap-4 xl:grid-cols-2">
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
