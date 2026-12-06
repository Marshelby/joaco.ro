import { MAX_UNIDADES_PROMOCION } from "@/lib/admin/pedido-promociones";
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

export function ajustarPacksHistoricos<Componente extends {
  cantidad: number;
  totalLinea: number;
  referencia: { totalOriginal: string };
}>(grupo: Omit<PromocionHistoricaPedido<Componente>, "subtotal" | "precioPack" | "ahorro"> & {
  subtotal: string;
  precioPack: string;
  ahorro: string;
}, unidades: number) {
  if (unidades === grupo.unidades) return grupo;
  if (!Number.isSafeInteger(unidades) || unidades < 1 || unidades > MAX_UNIDADES_PROMOCION) return null;
  const base = BigInt(grupo.unidades);
  const packs = BigInt(unidades);
  const escalar = (importe: string | number) => BigInt(importe) / base * packs;
  const subtotal = escalar(grupo.subtotal);
  const ahorro = escalar(grupo.ahorro);
  if (subtotal + ahorro > BigInt("9223372036854775807") || subtotal > BigInt(Number.MAX_SAFE_INTEGER)) return null;

  const componentes = [];
  for (const item of grupo.componentes) {
    const cantidad = escalar(Math.round(item.cantidad * 1000));
    if (cantidad < BigInt(1) || cantidad > BigInt("999999999999")) return null;
    componentes.push({
      ...item,
      cantidad: Number(cantidad) / 1000,
      totalLinea: Number(escalar(item.totalLinea)),
      referencia: { ...item.referencia, totalOriginal: String(escalar(item.referencia.totalOriginal)) },
    });
  }
  return { ...grupo, unidades, subtotal: String(subtotal), ahorro: String(ahorro), componentes };
}
