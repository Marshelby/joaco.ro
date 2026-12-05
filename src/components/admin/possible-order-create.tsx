"use client";

import { useOpenAdminOrder } from "./order-draft-provider";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";

export function PossibleOrderCreate({ id, version, compact = false }: { id: string; version: number; compact?: boolean }) {
  const abrir = useOpenAdminOrder();
  return <button type="button" className={cn(buttonVariants(), compact && "h-9 px-2.5 text-xs")}
    onClick={() => abrir({ tipo: "solicitud", id, version })}>Crear pedido</button>;
}
