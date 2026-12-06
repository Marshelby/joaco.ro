import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { tonoJornada } from "@/components/admin/jornada-colores";
import { PageHeader } from "@/components/shared/page-header";
import { PromotionOrderLink } from "@/components/admin/order-draft-provider";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { exigirSesionAdminPromociones, obtenerDetallePromocion, obtenerFotosComponentesPromocion } from "@/lib/admin/promociones";
import { dineroPromocion, uuidPromocion } from "@/lib/admin/promociones-modelo";
import { esPlantillaPortada } from "@/lib/admin/publicidad-promociones/portadas";
import { rutaPublicidad } from "@/lib/admin/publicidad-promociones/opciones";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

import { PortadaPublica } from "./portada-publica";

import { EstadoPromocion } from "../estado-promocion";
import { FotoProducto } from "../foto-producto";
import { AsignacionesPromocion, PrecioPromocion } from "../precios-promocion";

export const metadata: Metadata = { title: "Detalle de promoción" };

const fecha = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/Santiago",
});
const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";

export default async function DetallePromocionPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string | string[]; publicada?: string | string[] }>;
}) {
  const { id } = await params;
  const consulta = await searchParams;
  if (!uuidPromocion.test(id)) notFound();
  const seleccion = typeof consulta.version === "string" && uuidPromocion.test(consulta.version) ? consulta.version : null;
  const detalle = await obtenerDetallePromocion(id, seleccion);
  if (!detalle) notFound();

  const { activaId, version, componentes, historial, revision } = detalle;
  const fotos = await obtenerFotosComponentesPromocion(componentes.map((linea) => linea.producto_id));
  const activa = activaId !== null;
  const portada = activaId
    ? await (await exigirSesionAdminPromociones()).rpc("leer_seleccion_portada", { p_promocion: id })
    : null;
  const versionEstado = activa ? historial.find((item) => item.id === activaId) : historial.find((item) => item.publicadaEn);
  const estadoVersion = version && version.id === activaId ? "Vigente" : version?.publicadaEn ? "Publicada" : "Borrador";

  return (
    <div className="space-y-6">
      <PageHeader title={version?.nombre ?? "Promoción sin versión"} className="wrap-anywhere"
        actions={<div className="flex flex-wrap gap-2">
          <ActionLink href={ROUTES.adminPromotions} variant="secondary">Volver</ActionLink>
          {version?.publicadaEn ? (
            <ActionLink href={rutaPublicidad(id, version.id)} variant="secondary">Generar imagen publicitaria</ActionLink>
          ) : null}
          {activaId ? <PromotionOrderLink id={id} versionId={activaId} /> : null}
          <ActionLink href={ROUTES.adminPromotionEdit(id)}>Editar promoción</ActionLink>
        </div>} />

      {consulta.publicada === "1" && version?.publicadaEn ? (
        <p role="status" className="rounded-lg border border-border bg-primary/10 px-4 py-3 text-sm">Versión {version.numero} publicada.</p>
      ) : null}

      {activaId && (
        <PortadaPublica key={activaId} id={id} version={activaId}
          inicial={esPlantillaPortada(portada?.data) ? portada.data : null} errorLectura={Boolean(portada?.error)} />
      )}

      <div className="grid items-start gap-4 xl:grid-rows-[auto_1fr] xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <section className={`${panel} xl:col-start-2 xl:row-start-1`} aria-labelledby="precio-version">
          <h2 id="precio-version" className="font-semibold">Precio del pack</h2>
          <PrecioPromocion resumen={version?.resumen ?? null} />
          {version ? (
            <p className="text-sm text-muted-foreground">
              {version.modalidad === "porcentaje" ? `Descuento configurado · ${version.valor.replace(".", ",")}%` : `Precio final configurado · ${dineroPromocion(version.valor)}`}
            </p>
          ) : null}
          <AsignacionesPromocion componentes={componentes} />
        </section>

        <section className={`${panel} xl:col-start-1 xl:row-span-2 xl:row-start-1`} aria-labelledby="composicion-version">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${activa ? tonoJornada.completado : tonoJornada.informativo}`}>
              {activa ? "Promoción activa" : "Promoción inactiva"}
            </span>
            {version ? <span className="text-xs text-muted-foreground">Versión {version.numero} · {estadoVersion}</span> : null}
          </div>
          {version?.descripcion ? <p className="whitespace-pre-wrap text-sm text-muted-foreground wrap-anywhere">{version.descripcion}</p> : null}
          {versionEstado ? (
            <EstadoPromocion id={id} versionId={versionEstado.id} revision={revision} numero={versionEstado.numero}
              nombre={versionEstado.nombre} activa={activa} />
          ) : <p className="text-sm text-muted-foreground">La activación requiere una versión publicada.</p>}
          <h2 id="composicion-version" className="border-t border-border pt-4 font-semibold">Composición del pack</h2>
          {componentes.length ? (
            <ol className="divide-y divide-border rounded-lg border border-border">
              {componentes.map((linea) => (
                <li key={linea.posicion} className="flex items-start gap-2 p-2.5 text-sm">
                  <FotoProducto ruta={fotos.get(linea.producto_id)} />
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <p className="font-semibold">{linea.nombre_producto_snapshot}</p>
                    <p className="text-xs text-muted-foreground">{linea.nombre_presentacion_snapshot}</p>
                    <p className="mt-1 text-xs font-medium tabular-nums">
                      {formatearCantidadPreparacionEntrega(Number(linea.cantidad), linea.nombre_presentacion_snapshot, linea.unidad_snapshot, linea.modo_cantidad_snapshot)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted-foreground">Sin componentes registrados.</p>}
        </section>

        <section className={`${panel} xl:col-start-2 xl:row-start-2`} aria-labelledby="historial-versiones">
          <h2 id="historial-versiones" className="font-semibold">Historial de versiones</h2>
          {historial.length ? (
            <ol className="divide-y divide-border rounded-lg border border-border">
              {historial.map((item) => (
                <li key={item.id}>
                  <ActionLink
                    href={`${ROUTES.adminPromotionDetail(id)}?version=${item.id}`}
                    aria-current={version?.id === item.id ? "page" : undefined}
                    variant="quiet"
                    className={`flex w-full flex-wrap justify-between gap-x-4 gap-y-1 p-3 text-left wrap-anywhere ${version?.id === item.id ? "bg-primary/10" : ""}`}
                  >
                    <div className="min-w-0 wrap-anywhere">
                      <p>Versión {item.numero} · {item.nombre}</p>
                      <p className="text-xs font-normal text-muted-foreground">
                        {item.id === activaId ? "Vigente" : item.publicadaEn ? "Publicada" : "Borrador"} · {fecha.format(new Date(item.publicadaEn ?? item.creadaEn))}
                      </p>
                    </div>
                    <span className="tabular-nums">{dineroPromocion(item.precio)}</span>
                  </ActionLink>
                </li>
              ))}
            </ol>
          ) : <p className="text-sm text-muted-foreground">Sin versiones registradas.</p>}
        </section>
      </div>
    </div>
  );
}
