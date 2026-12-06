"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";

import { aceptarPedidoAdmin } from "@/app/(admin)/admin/pedidos/actions";
import { PendingButton } from "@/components/ui/pending-button";
import { AdminOrderLink } from "./order-draft-provider";
import { actionLinkVariants } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";

export function OrderAcceptAction({ pedidoId, editable, version }: { pedidoId: string; editable: boolean; version?: string }) {
  if (!editable) return <OrderAcceptForm pedidoId={pedidoId} version={version} />;

  return <AdminOrderLink href={`${ROUTES.adminOrders}/aceptar/${pedidoId}`}
    origen={{ tipo: "aceptar", id: pedidoId }} className={actionLinkVariants({ className: "w-full sm:w-auto" })}>
    Aceptar pedido
  </AdminOrderLink>;
}

function OrderAcceptForm({ pedidoId, version }: { pedidoId: string; version?: string }) {
  const router = useRouter();
  const [estado, accion, pendiente] = useActionState(aceptarPedidoAdmin, {});

  useEffect(() => {
    if (estado.aceptado) router.refresh();
  }, [estado.aceptado, router]);

  return (
    <form action={accion} className="space-y-2">
      <input type="hidden" name="pedidoId" value={pedidoId} />
      {version && <input type="hidden" name="version" value={version} />}
      <PendingButton type="submit" pending={pendiente} pendingLabel="Aceptando…" className="w-full sm:w-auto">
        {version ? "Aceptar sin cambios" : "Aceptar pedido"}
      </PendingButton>
      <p aria-live="polite" className={estado.error ? "text-sm text-destructive" : "text-sm text-primary"}>
        {estado.error ?? (estado.aceptado ? "Pedido confirmado." : "")}
      </p>
    </form>
  );
}
