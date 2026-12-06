import { notFound, redirect } from "next/navigation";
import { z } from "zod";

import { AdminOrderRoute } from "@/components/admin/order-draft-provider";
import { PageHeader } from "@/components/shared/page-header";
import { ActionLink } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { administradorComercial } from "@/lib/admin/cliente-comercial";
import { pedidoTienePromociones } from "@/lib/admin/pedidos";

export default async function AceptarPedidoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const db = await administradorComercial();
  if (await pedidoTienePromociones(db, id)) redirect(ROUTES.adminOrder(id));
  return <div className="space-y-6">
    <PageHeader title="Aceptar pedido"
      actions={<ActionLink href={ROUTES.adminOrders} variant="secondary">Volver a pedidos</ActionLink>} />
    <AdminOrderRoute origen={{ tipo: "aceptar", id }} />
  </div>;
}
