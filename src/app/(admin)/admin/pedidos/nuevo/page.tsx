import type { Metadata } from "next";
import { AdminOrderRoute } from "@/components/admin/order-draft-provider";
import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { uuidPromocion } from "@/lib/admin/promociones-modelo";
import { ROUTES } from "@/config/routes";

export const metadata: Metadata = { title: "Crear pedido" };

export default async function AdminNewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ cliente_id?: string | string[]; reciclar?: string | string[]; promocion?: string | string[]; version?: string | string[] }>;
}) {
  const { cliente_id: cliente, reciclar, promocion, version } = await searchParams;
  const enlacePromocional = promocion !== undefined || version !== undefined;
  const origen = typeof promocion === "string" && typeof version === "string"
    && uuidPromocion.test(promocion) && uuidPromocion.test(version)
    ? { tipo: "promocion" as const, id: promocion, versionId: version }
    : enlacePromocional ? null : { tipo: "nuevo" as const, cliente, reciclar };
  return <div className="space-y-6">
    <PageHeader title={origen?.tipo === "nuevo" && origen.reciclar !== undefined ? "Reciclar pedido" : "Crear pedido"} eyebrow="Gestión administrativa"
      actions={<ActionLink href={ROUTES.adminOrders} variant="secondary">Volver a pedidos</ActionLink>} />
    {origen ? <AdminOrderRoute origen={origen} /> : <p role="alert">El enlace de la promoción es inválido. Vuelve a Promociones y elige una versión activa.</p>}
  </div>;
}
