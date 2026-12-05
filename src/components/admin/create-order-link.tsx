"use client";

import { AdminOrderLink } from "./order-draft-provider";
import { actionLinkVariants } from "@/components/ui/action-link";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/config/routes";

export function CreateOrderLink({ clienteId, className }: { clienteId?: string; className?: string }) {
  return <AdminOrderLink href={ROUTES.adminNewOrder(clienteId)} origen={{ tipo: "nuevo", cliente: clienteId }} className={cn(actionLinkVariants(), className)}>Crear pedido</AdminOrderLink>;
}
