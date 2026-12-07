import "server-only";

import type { ModoCantidadSnapshot } from "@/lib/order-preparation";

export type ComponentePromocionCuenta = {
  id: string;
  nombre: string;
  presentacion: string | null;
  unidad: string;
  modoCantidad: ModoCantidadSnapshot | null;
  cantidad: number;
  contenidoPresentacion: number | null;
  rutaImagen?: string | null;
};

export type PromocionCuenta = {
  id: string;
  pedidoId: string;
  versionId: string;
  versionCandidataId: string | null;
  portadaId: string | null;
  nombre: string;
  unidades: number;
  originalPack: string;
  precioPack: string;
  subtotal: string;
  ahorro: string;
  componentes: ComponentePromocionCuenta[];
};

export type EntregaLineaCuenta = { cantidad: number | null; importe: number | null };

export function validarPromocionesPedidoCuenta(
  pedidoId: string,
  grupos: readonly PromocionCuenta[],
  items: readonly { id: string; pedido_promocion_id: string | null }[],
): readonly PromocionCuenta[] {
  const pendientes = new Map(items.flatMap((item) => item.pedido_promocion_id === null
    ? [] : [[item.id, item.pedido_promocion_id] as const]));
  if (!Array.isArray(grupos as unknown)) throw new Error("No fue posible cargar las promociones del pedido.");
  for (const grupo of grupos) {
    if (grupo.pedidoId !== pedidoId || !Array.isArray(grupo.componentes) || !grupo.componentes.length) {
      throw new Error("No fue posible recuperar la agrupación histórica del pedido.");
    }
    for (const componente of grupo.componentes) {
      if (pendientes.get(componente.id) !== grupo.id) {
        throw new Error("Las líneas promocionales del pedido no coinciden con sus agrupaciones.");
      }
      pendientes.delete(componente.id);
    }
  }
  if (pendientes.size) throw new Error("No fue posible recuperar las promociones registradas del pedido.");
  return grupos;
}
