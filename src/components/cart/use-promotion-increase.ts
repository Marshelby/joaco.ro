import { useState, useSyncExternalStore } from "react";

import { useCart } from "@/components/cart/cart-provider";
import { promotionCartEnabled } from "@/config/promotion-checkout";
import { mensajesPromocion } from "@/lib/cart-promotions";

type Result = Awaited<ReturnType<ReturnType<typeof useCart>["agregarPromocion"]>>;

const pending = new Set<string>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function notify() {
  for (const listener of listeners) listener();
}

export function promotionResultMessage(result: Result) {
  if (result === "promociones_deshabilitadas") return "Por ahora no se pueden agregar promociones al carrito.";
  if (result === "almacenamiento") return "No pudimos guardar el carrito. Revisa la selección antes de volver a intentarlo.";
  if (result === "seleccion_modificada") return "La selección cambió mientras se validaba. Revisa tu carrito.";
  return mensajesPromocion[result];
}

export function usePromotionIncrease(id: string | undefined, existing: boolean) {
  const { agregarPromocion, incrementarPromocion, isHydrated, errorAlmacenamiento } = useCart();
  const [result, setResult] = useState<Result | null>(null);
  const busy = useSyncExternalStore(subscribe, () => !!id && pending.has(id), () => false);
  const disabled = !promotionCartEnabled || !id || !isHydrated || errorAlmacenamiento;

  async function increase() {
    if (disabled || !id || pending.has(id)) return;
    pending.add(id);
    setResult(null);
    notify();
    try {
      setResult(await (existing ? incrementarPromocion(id) : agregarPromocion(id)));
    } catch {
      setResult("red_temporal");
    } finally {
      pending.delete(id);
      notify();
    }
  }

  return { increase, busy, disabled, isHydrated, errorAlmacenamiento, result };
}
