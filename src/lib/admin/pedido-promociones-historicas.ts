import { hasQuantityPrecision } from "@/lib/cart-quantity";
import type { ItemPedidoAdmin } from "@/lib/admin/pedidos";
import type { ModoCantidadSnapshot } from "@/lib/order-preparation";

export type ReferenciaComponentePedido = {
  grupoId: string;
  versionId: string;
  componenteId: string;
  productoId: string | null;
  presentacionId: string | null;
  modoCantidad: ModoCantidadSnapshot | null;
  totalOriginal: bigint;
};

export type ComponentePromocionalPedido = ItemPedidoAdmin & {
  referencia: ReferenciaComponentePedido;
};

export type PromocionHistoricaPedido<Componente = ComponentePromocionalPedido> = {
  id: string;
  versionId: string;
  numeroVersion: number;
  nombre: string;
  unidades: number;
  subtotal: bigint;
  precioPack: bigint;
  ahorro: bigint;
  componentes: Componente[];
};

type LineaAgrupable = { referencia?: { grupoId: string; versionId: string } | null };

function tieneReferencia<Item extends LineaAgrupable>(item: Item): item is Item & { referencia: NonNullable<Item["referencia"]> } {
  return item.referencia != null;
}

type GrupoHistorico = Omit<PromocionHistoricaPedido, "componentes">;

export function agruparProductosPedido<
  Item extends LineaAgrupable,
  Grupo extends Pick<GrupoHistorico, "id" | "versionId"> = GrupoHistorico,
>(
  items: readonly Item[],
  grupos: readonly Grupo[],
) {
  const normales: Item[] = [];
  const promociones: (Grupo & { componentes: (Item & { referencia: NonNullable<Item["referencia"]> })[] })[] = grupos.map((grupo) => ({ ...grupo, componentes: [] }));
  const porId = new Map(promociones.map((grupo) => [grupo.id, grupo]));

  for (const item of items) {
    if (!tieneReferencia(item)) {
      normales.push(item);
      continue;
    }
    const grupo = porId.get(item.referencia.grupoId);
    if (!grupo || grupo.versionId !== item.referencia.versionId) {
      throw new Error("No fue posible asociar una línea con su promoción histórica.");
    }
    grupo.componentes.push(item);
  }
  if (promociones.some((grupo) => !grupo.componentes.length)) {
    throw new Error("No fue posible recuperar los componentes de una promoción histórica.");
  }
  return { normales, promociones };
}

// Replica el cociente entero de Fase 05 para vistas previas de cantidades.
export function prorratearAsignacionPromocional(asignado: string | number, solicitada: number, cantidad: number, fraccionable: boolean) {
  if (!hasQuantityPrecision(solicitada) || solicitada < 0.001 || solicitada >= 1e9 ||
      !hasQuantityPrecision(cantidad) || cantidad < 0 || cantidad > solicitada ||
      (!fraccionable && !Number.isInteger(cantidad)) ||
      !/^\d+$/.test(String(asignado)) || !Number.isSafeInteger(Number(asignado))) return null;

  const base = BigInt(Math.round(solicitada * 1000));
  const unidades = BigInt(Math.round(cantidad * 1000));
  const dos = BigInt(2);
  return (dos * unidades * BigInt(asignado) + base) / (dos * base);
}
