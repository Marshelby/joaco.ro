"use client";

import { AdminOrderLink } from "./order-draft-provider";
import { actionLinkVariants } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";

export function RecycleOrderLink({ pedidoId }: { pedidoId: string }) {
  return <AdminOrderLink href={ROUTES.adminRecycleOrder(pedidoId)} origen={{ tipo: "nuevo", reciclar: pedidoId }} className={actionLinkVariants({ variant: "secondary" })}>Reciclar pedido</AdminOrderLink>;
}
