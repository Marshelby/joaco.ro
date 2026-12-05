import type { Metadata } from "next";
import { AdminOrderRoute } from "@/components/admin/order-draft-provider";
import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";

export const metadata: Metadata = { title: "Crear pedido" };

export default async function AdminNewOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ cliente_id?: string | string[]; reciclar?: string | string[] }>;
}) {
  const { cliente_id: cliente, reciclar } = await searchParams;
  return <div className="space-y-6">
    <PageHeader title={reciclar !== undefined ? "Reciclar pedido" : "Crear pedido"} eyebrow="Gestión administrativa"
      actions={<ActionLink href={ROUTES.adminOrders} variant="secondary">Volver a pedidos</ActionLink>} />
    <AdminOrderRoute origen={{ tipo: "nuevo", cliente, reciclar }} />
  </div>;
}
