import { z } from "zod";

import { importesPromocion, MAX_UNIDADES_PROMOCION } from "@/lib/admin/pedido-promociones";
import { COSTO_DESPACHO_BASE, UMBRAL_DESPACHO_GRATIS } from "@/lib/delivery-pricing";

export const versionPublicaId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
export const MAX_LINEAS_COMERCIALES = 100;
const MAX_CLP = BigInt("9223372036854775807");
const MAX_MILESIMAS = BigInt(999_999_999_999);
const MIL = BigInt(1000);
const CERO = BigInt(0);
const clp = z.string().regex(/^(0|[1-9][0-9]{0,18})$/);

const componente = z.object({
  nombre: z.string(),
  presentacion: z.string(),
  cantidad: z.number().positive(),
  contenido_presentacion: z.number().positive(),
  unidad: z.string(),
  modo_cantidad: z.enum(["kg_fraccionable", "presentacion_cerrada", "unidad"]),
  imagen: z.string().nullable(),
  precio_original_unitario_clp: clp,
  total_original_clp: clp,
  total_promocional_clp: clp,
  ahorro_clp: clp,
});

const version = z.object({
  version_publica_id: versionPublicaId,
  nombre: z.string(),
  descripcion: z.string().nullable(),
  portada_publica: versionPublicaId.nullish(),
  total_original_clp: clp,
  total_promocional_clp: clp,
  ahorro_clp: clp,
  componentes: z.array(componente).min(1),
});

export type VersionPromocional = z.infer<typeof version>;
export const lineaPromocional = z.object({
  tipo: z.literal("promocion"),
  version: version,
  revisionSeleccion: z.string(),
  unidades: z.number().int().positive(),
});
export type LineaPromocional = z.infer<typeof lineaPromocional>;

const estadosPublicos = z.enum([
  "no_encontrada", "desactivada", "reemplazada", "componentes_indisponibles",
  "formato_modificado", "inconsistencia_monetaria",
]);
const respuesta = z.array(z.union([
  z.object({ version_publica_id: versionPublicaId, estado: estadosPublicos }),
  z.object({ version_publica_id: versionPublicaId, estado: z.literal("vigente"), version }),
]));
type ValidacionPublica = z.infer<typeof respuesta>[number];
export type IncidenciaPromocional = z.infer<typeof estadosPublicos> | "limite_excedido" | "red_temporal" | "pendiente";
export type EstadoPromocional = IncidenciaPromocional | "vigente";

export const mensajesPromocion: Record<EstadoPromocional, string> = {
  vigente: "Disponible",
  pendiente: "Validación pendiente",
  no_encontrada: "Versión publicada no encontrada",
  desactivada: "Promoción desactivada",
  reemplazada: "Esta versión fue reemplazada",
  componentes_indisponibles: "Componentes indisponibles",
  formato_modificado: "Cambió el formato físico de un componente",
  inconsistencia_monetaria: "Inconsistencia en los importes de la promoción",
  limite_excedido: "La selección supera los límites del pedido",
  red_temporal: "No se pudo validar. Intenta nuevamente",
};

function milesimas(cantidad: number) {
  const entero = Math.round(cantidad * 1000);
  return Number.isSafeInteger(entero) && entero > 0 && entero / 1000 === cantidad
    ? BigInt(entero)
    : null;
}

export function calcularPromocion(linea: LineaPromocional) {
  return importesPromocion({
    original: linea.version.total_original_clp,
    precio: linea.version.total_promocional_clp,
    unidades: linea.unidades,
  });
}

export function expandirComponentes(linea: LineaPromocional) {
  const unidades = BigInt(linea.unidades);
  return linea.version.componentes.map((detalle) => {
    const cantidad = milesimas(detalle.cantidad);
    return { ...detalle, cantidadTotalMilesimas: cantidad === null ? null : cantidad * unidades };
  });
}

export function revisarPromocion(linea: LineaPromocional): IncidenciaPromocional | null {
  if (linea.unidades > MAX_UNIDADES_PROMOCION) return "limite_excedido";
  const { original, subtotal, ahorro } = calcularPromocion(linea);
  if (original > MAX_CLP) return "limite_excedido";
  if (subtotal <= CERO || ahorro <= CERO || ahorro !== BigInt(linea.version.ahorro_clp) * BigInt(linea.unidades)) {
    return "inconsistencia_monetaria";
  }

  let originalComponentes = CERO;
  let promocionalComponentes = CERO;
  for (const detalle of expandirComponentes(linea)) {
    if (detalle.cantidadTotalMilesimas === null || milesimas(detalle.contenido_presentacion) === null
      || (detalle.modo_cantidad !== "kg_fraccionable" && !Number.isInteger(detalle.cantidad))) {
      return "formato_modificado";
    }
    if (detalle.cantidadTotalMilesimas > MAX_MILESIMAS) return "limite_excedido";
    const originalComponente = BigInt(detalle.total_original_clp);
    const promocionalComponente = BigInt(detalle.total_promocional_clp);
    const cantidadPack = milesimas(detalle.cantidad);
    if (cantidadPack === null) return "formato_modificado";
    const referencia = BigInt(detalle.precio_original_unitario_clp);
    if ((referencia * cantidadPack + MIL / BigInt(2)) / MIL !== originalComponente
      || originalComponente - promocionalComponente !== BigInt(detalle.ahorro_clp)) return "inconsistencia_monetaria";
    originalComponentes += originalComponente;
    promocionalComponentes += promocionalComponente;
  }
  const unidades = BigInt(linea.unidades);
  return originalComponentes * unidades === original && promocionalComponentes * unidades === subtotal
    ? null : "inconsistencia_monetaria";
}

export function compararVersiones(guardada: VersionPromocional, vigente: VersionPromocional): IncidenciaPromocional | null {
  if (guardada.componentes.length !== vigente.componentes.length) return "formato_modificado";
  for (const [indice, detalle] of guardada.componentes.entries()) {
    const actual = vigente.componentes[indice];
    if (detalle.cantidad !== actual.cantidad || detalle.contenido_presentacion !== actual.contenido_presentacion
      || detalle.modo_cantidad !== actual.modo_cantidad || detalle.unidad !== actual.unidad
      || detalle.nombre !== actual.nombre || detalle.presentacion !== actual.presentacion) return "formato_modificado";
    if (detalle.precio_original_unitario_clp !== actual.precio_original_unitario_clp
      || detalle.total_original_clp !== actual.total_original_clp
      || detalle.total_promocional_clp !== actual.total_promocional_clp
      || detalle.ahorro_clp !== actual.ahorro_clp) return "inconsistencia_monetaria";
  }
  return guardada.total_original_clp === vigente.total_original_clp
    && guardada.total_promocional_clp === vigente.total_promocional_clp
    && guardada.ahorro_clp === vigente.ahorro_clp ? null : "inconsistencia_monetaria";
}

export async function consultarVersionesPromocionales(ids: readonly string[], signal?: AbortSignal) {
  const resultados = new Map<string, ValidacionPublica>();
  for (let inicio = 0; inicio < ids.length; inicio += MAX_LINEAS_COMERCIALES) {
    const lote = ids.slice(inicio, inicio + MAX_LINEAS_COMERCIALES);
    const res = await fetch(`/api/promociones/validar?ids=${lote.join(",")}`, {
      cache: "no-store",
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(20000)]) : AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error("Validación promocional no disponible");
    const datos = respuesta.parse(await res.json());
    for (const dato of datos) {
      if (!lote.includes(dato.version_publica_id) || resultados.has(dato.version_publica_id)
        || (dato.estado === "vigente" && dato.version.version_publica_id !== dato.version_publica_id)) {
        throw new Error("Respuesta de validación inconsistente");
      }
      resultados.set(dato.version_publica_id, dato);
    }
    if (datos.length !== lote.length) throw new Error("Validación promocional incompleta");
  }
  return resultados;
}

export function cotizarCarritoMixto(subtotal: bigint) {
  const umbral = BigInt(UMBRAL_DESPACHO_GRATIS);
  const costoEntrega = subtotal < umbral ? BigInt(COSTO_DESPACHO_BASE) : CERO;
  return {
    subtotal,
    costoEntrega,
    totalEstimado: subtotal + costoEntrega,
    faltanteParaGratis: subtotal < umbral ? umbral - subtotal : CERO,
    tieneDespachoGratis: subtotal >= umbral,
  };
}

export function excedeTotalComercial(total: bigint) {
  return total > BigInt(9_000_000_000_000);
}
