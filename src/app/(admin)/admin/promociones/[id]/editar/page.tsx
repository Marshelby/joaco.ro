import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { exigirIdentidadAdminPromociones, obtenerCatalogoPromociones, obtenerDetallePromocion } from "@/lib/admin/promociones";
import { uuidPromocion } from "@/lib/admin/promociones-modelo";

import { FormularioPromocion } from "../../formulario-promocion";

export const metadata: Metadata = { title: "Editar promoción" };

export default async function EditarPromocionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidPromocion.test(id)) notFound();
  const detalle = await obtenerDetallePromocion(id);
  if (!detalle) notFound();
  const [catalogo, { identidad }] = await Promise.all([obtenerCatalogoPromociones(), exigirIdentidadAdminPromociones()]);
  const activa = detalle.activaId !== null;
  const version = detalle.version;

  return (
    <div className="space-y-6">
      <PageHeader title="Editar promoción"
        description="Al publicar se creará una versión con los precios vigentes del catálogo. El historial y los pedidos asociados se conservan."
        actions={<ActionLink href={ROUTES.adminPromotionDetail(id)} variant="secondary">Volver al detalle</ActionLink>} />
      <FormularioPromocion key={`${id}:${detalle.revision}`} catalogo={catalogo} administrador={identidad}
        destino={{ id, revision: detalle.revision, activa }}
        inicial={{
          nombre: version?.nombre ?? "",
          descripcion: version?.descripcion ?? "",
          modalidad: version?.modalidad ?? "porcentaje",
          valor: version?.valor ?? "",
          activar: activa,
          etiquetas: detalle.componentes.map((linea) => `${linea.nombre_producto_snapshot} · ${linea.nombre_presentacion_snapshot}`),
          componentes: detalle.componentes.map((linea) => ({
            presentacion_id: linea.presentacion_producto_id,
            cantidad: linea.cantidad.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1"),
          })),
        }}
      />
    </div>
  );
}
