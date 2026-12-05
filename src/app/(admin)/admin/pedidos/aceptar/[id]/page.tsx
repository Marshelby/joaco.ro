import { AdminOrderRoute } from "@/components/admin/order-draft-provider";
import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";

export default async function AceptarPedidoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <div className="space-y-6">
    <PageHeader title="Aceptar pedido"
      actions={<ActionLink href={ROUTES.adminOrders} variant="secondary">Volver a pedidos</ActionLink>} />
    <AdminOrderRoute origen={{ tipo: "aceptar", id }} />
  </div>;
}
