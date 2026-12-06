"use client";

import { AdminOrderLink } from "./order-draft-provider";
import { actionLinkVariants } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { puedeReciclarPedido } from "@/lib/admin/pedido-reciclaje";

export function RecycleOrderLink({ pedidoId, estado }: { pedidoId: string; estado: string }) {
  if (!puedeReciclarPedido(estado)) return null;
  return <AdminOrderLink href={ROUTES.adminRecycleOrder(pedidoId)} origen={{ tipo: "nuevo", reciclar: pedidoId }} className={actionLinkVariants({ variant: "secondary" })}>Reciclar pedido</AdminOrderLink>;
}
