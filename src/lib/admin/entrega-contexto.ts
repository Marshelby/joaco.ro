import "server-only";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import type { ResultadoEntrega } from "@/lib/admin/resultado-entrega";
import { leerEvidenciaIntentos, type EvidenciaIntento } from "@/lib/admin/evidencia-intentos";
import { leerUltimoFalloEntrega } from "@/lib/admin/intentos-entrega";
import { cache } from "react";
import { obtenerNombresResponsables, rolResponsable } from "@/lib/admin/responsables";

export type ContextoEntrega = {
  disponible: boolean;
  intento?: EvidenciaIntento | null;
  observacion: { texto: string; actor_id: string | null; fecha: string; autor?: string } | null;
  salida: { item_pedido_id: string; cantidad_preparada: number; importe_linea_operativo: number | null }[] | null;
  venta: { total: number | null; productos: { item_pedido_id: string; cantidad_entregada: number; importe_definitivo: number | null }[] } | null;
};
type Fila = Record<string, unknown>;
const objeto = (v: unknown): Fila => v && typeof v === "object" && !Array.isArray(v) ? v as Fila : {};
const lista = (v: unknown): Fila[] => Array.isArray(v) ? v.map(objeto) : [];
const importe = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null;
const cantidad = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

export const leerContextoEntrega = cache(async (id: string, fecha?: string | null, estado?: string): Promise<ContextoEntrega> => {
  const db = await crearClienteSupabaseServidor();
  const [{ data, error }, intentos, fallo] = await Promise.all([
    db.rpc("leer_contexto_entrega_admin", { p_pedido_id: id }),
    estado === "entregado" || estado === "entrega_fallida" ? leerEvidenciaIntentos(fecha ?? null, id) : null,
    estado === "entrega_fallida" ? leerUltimoFalloEntrega(id) : null,
  ]);
  const candidatos = intentos?.filter(i => i.estado === estado && (estado !== "entrega_fallida" || i.version === fallo?.version)) ?? [];
  const intento = candidatos.length === 1 ? candidatos[0] : null;
  // Despliegue compatible antes del SQL: no inventar ceros ni ocultar otros errores.
  if (error) {
    if (["PGRST202", "42883"].includes(error.code)) return { disponible: false, intento, observacion: null, salida: null, venta: null };
    throw error;
  }
  const contexto = objeto(data), o = objeto(contexto.observacion), v = objeto(contexto.venta);
  const observacion = typeof o.texto === "string" && typeof o.fecha === "string"
    ? { texto: o.texto, actor_id: typeof o.actor_id === "string" ? o.actor_id : null, fecha: o.fecha } : null;
  const salidaVigente = estado === "en_reparto" && contexto.salida_vinculada === true && Array.isArray(contexto.salida)
    ? lista(contexto.salida).flatMap(p => typeof p.item_pedido_id === "string" && cantidad(p.cantidad_preparada)
      ? [{ item_pedido_id: p.item_pedido_id, cantidad_preparada: p.cantidad_preparada, importe_linea_operativo: importe(p.importe_linea_operativo) }] : [])
    : null;
  return {
    disponible: true,
    intento,
    observacion: estado === "entrega_fallida" ? null : observacion,
    salida: intento?.lineas.flatMap(p =>
      p.enviada !== null && cantidad(Number(p.enviada))
        ? [{ item_pedido_id: p.id, cantidad_preparada: Number(p.enviada), importe_linea_operativo: p.importe_enviado === null ? null : importe(Number(p.importe_enviado)) }] : []) ?? salidaVigente,
    venta: estado !== "entrega_fallida" && contexto.venta ? { total: importe(v.total), productos: lista(v.productos).flatMap(p =>
      typeof p.item_pedido_id === "string" && cantidad(p.cantidad_entregada)
        ? [{ item_pedido_id: p.item_pedido_id, cantidad_entregada: p.cantidad_entregada, importe_definitivo: importe(p.importe_definitivo) }] : []) } : null,
  };
});

export function responsableObservacion(observacion: ContextoEntrega["observacion"], resultado?: ResultadoEntrega) {
  const id = observacion?.actor_id;
  const rol = id && id === resultado?.actor?.id ? rolResponsable(resultado?.rol_actor) : undefined;
  return { id, rol };
}

export async function obtenerContextoEntrega(id: string, resultados: Promise<Record<string, ResultadoEntrega>>, fecha: string | null, estado: string): Promise<ContextoEntrega> {
  const [contexto, entregas] = await Promise.all([leerContextoEntrega(id, fecha, estado), resultados]);
  if (!contexto.observacion) return contexto;
  const actor = responsableObservacion(contexto.observacion, entregas[id]);
  const nombre = await obtenerNombresResponsables([actor]);
  return { ...contexto, observacion: { ...contexto.observacion, autor: nombre(actor) } };
}
