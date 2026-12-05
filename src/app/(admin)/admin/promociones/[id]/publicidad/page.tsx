import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { obtenerDetallePromocion } from "@/lib/admin/promociones";
import { uuidPromocion } from "@/lib/admin/promociones-modelo";

import { EditorPublicidad } from "./editor-publicidad";

export const metadata: Metadata = { title: "Generar imagen publicitaria" };

export default async function PublicidadPromocionPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ version?: string | string[] }>;
}) {
  const { id } = await params;
  const { version: versionSolicitada } = await searchParams;
  if (!uuidPromocion.test(id) || typeof versionSolicitada !== "string" || !uuidPromocion.test(versionSolicitada)) notFound();

  const versionId = versionSolicitada.toLowerCase();
  const detalle = await obtenerDetallePromocion(id, versionId);
  const version = detalle?.version;
  if (!detalle || version?.id !== versionId || !version.publicadaEn || !version.resumen || !detalle.componentes.length) notFound();
  const estado = detalle.activaId === versionId ? "vigente" : detalle.activaId ? "historica" : "inactiva";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Generar imagen publicitaria"
        description={`${version.nombre} · Versión publicada ${version.numero}`}
        actions={<ActionLink href={`${ROUTES.adminPromotionDetail(id)}?version=${versionId}`} variant="secondary">Volver al detalle</ActionLink>}
      />
      <EditorPublicidad
        key={versionId}
        id={id}
        version={versionId}
        numero={version.numero}
        nombre={version.nombre}
        estadoInicial={estado}
        total={detalle.componentes.length}
        tieneDescripcion={Boolean(version.descripcion?.trim())}
      />
    </div>
  );
}
