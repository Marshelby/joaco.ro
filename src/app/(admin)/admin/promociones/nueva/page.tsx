import type { Metadata } from "next";

import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { exigirIdentidadAdminPromociones, obtenerCatalogoPromociones } from "@/lib/admin/promociones";

import { FormularioPromocion } from "../formulario-promocion";

export const metadata: Metadata = { title: "Crear promoción" };

export default async function CrearPromocionPage() {
  const [catalogo, { identidad }] = await Promise.all([obtenerCatalogoPromociones(), exigirIdentidadAdminPromociones()]);
  return (
    <div className="space-y-6">
      <PageHeader title="Crear promoción" actions={<ActionLink href={ROUTES.adminPromotions} variant="secondary">Volver</ActionLink>} />
      <FormularioPromocion administrador={identidad} catalogo={catalogo} destino={null} />
    </div>
  );
}
