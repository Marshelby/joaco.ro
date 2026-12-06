import { z } from "zod";

export const MAX_UNIDADES_PROMOCION = 999_999_999_999;
const MAX_ORIGINAL = BigInt("9223372036854775807");
const MAX_CANTIDAD_MILESIMAS = BigInt("999999999999");
const importePublicado = z.string().regex(/^\d{1,19}$/);
const cantidadPublicada = z.string().regex(/^\d{1,12}(\.\d{1,3})?$/);

const componentePedido = z.strictObject({
  posicion: z.number().int().positive(),
  productoId: z.uuid(),
  presentacionId: z.uuid(),
  nombre: z.string(),
  presentacion: z.string(),
  unidad: z.string(),
  modo: z.enum(["kg_fraccionable", "presentacion_cerrada", "unidad"]),
  cantidad: cantidadPublicada,
  cantidadPresentacion: cantidadPublicada,
});

export const solicitudPromocionPedido = z.strictObject({
  promocionVersionId: z.uuid(),
  unidades: z.number().int().min(1).max(MAX_UNIDADES_PROMOCION),
});

export const fichaPromocionPedido = z.strictObject({
  promocionId: z.uuid(),
  promocionVersionId: z.uuid(),
  nombre: z.string(),
  precio: importePublicado,
  original: importePublicado,
  rutaImagen: z.string().nullable(),
  componentes: z.array(componentePedido).min(1),
});

const grupoPromocionPedido = fichaPromocionPedido.extend({
  id: z.uuid(),
  unidades: solicitudPromocionPedido.shape.unidades,
});
export const gruposPromocionPedido = z.array(grupoPromocionPedido).max(100).refine((grupos) => new Set(grupos.map((grupo) => grupo.id)).size === grupos.length);

export const referenciaPromocionPedido = grupoPromocionPedido.pick({
  id: true, promocionId: true, promocionVersionId: true, precio: true, original: true,
});

export type ReferenciaPromocionPedido = z.infer<typeof referenciaPromocionPedido>;
export type SolicitudPromocionPedido = z.infer<typeof solicitudPromocionPedido>;
export type FichaPromocionPedido = z.infer<typeof fichaPromocionPedido>;
export type GrupoPromocionPedido = z.infer<typeof grupoPromocionPedido>;
export type TarjetaPromocionPedido = Omit<FichaPromocionPedido, "componentes">;

function cantidadMilesimas(cantidad: string) {
  const [entera, decimal = ""] = cantidad.split(".");
  return BigInt(entera) * BigInt(1000) + BigInt(decimal.padEnd(3, "0"));
}

export function cantidadComponentePromocion(cantidad: string, unidades: number) {
  const total = cantidadMilesimas(cantidad) * BigInt(unidades);
  const entero = total / BigInt(1000);
  const decimal = (total % BigInt(1000)).toString().padStart(3, "0").replace(/0+$/, "");
  return decimal ? `${entero},${decimal}` : entero.toString();
}

export function importesPromocion(grupo: Pick<GrupoPromocionPedido, "precio" | "original" | "unidades">) {
  const unidades = BigInt(grupo.unidades);
  const subtotal = BigInt(grupo.precio) * unidades;
  const original = BigInt(grupo.original) * unidades;
  return { subtotal, ahorro: original - subtotal, original };
}

export function subtotalPromociones(grupos: readonly GrupoPromocionPedido[], maximo: number) {
  let subtotal = BigInt(0);
  for (const grupo of grupos) {
    if (!Number.isSafeInteger(grupo.unidades) || grupo.unidades < 1 || grupo.unidades > MAX_UNIDADES_PROMOCION) return null;
    const importes = importesPromocion(grupo);
    if (importes.subtotal <= BigInt(0) || importes.ahorro <= BigInt(0) || importes.original > MAX_ORIGINAL
      || grupo.componentes.some((item) => cantidadMilesimas(item.cantidad) * BigInt(grupo.unidades) > MAX_CANTIDAD_MILESIMAS)) return null;
    subtotal += importes.subtotal;
    if (subtotal > BigInt(maximo)) return null;
  }
  return Number(subtotal);
}
