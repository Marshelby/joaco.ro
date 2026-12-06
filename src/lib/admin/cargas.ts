import { leerEvidenciaIntentos } from "@/lib/admin/evidencia-intentos";
import { leerPorIds, obtenerPromocionesHistoricasPorPedido, referenciaHistoricaComponente } from "@/lib/admin/pedidos";
import { agruparProductosPedido } from "@/lib/admin/pedido-promociones-historicas";
import type { ModoCantidadSnapshot } from "@/lib/order-preparation";
import { obtenerNombresResponsables, describirAccionRuta, responsableCarga } from "@/lib/admin/responsables";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";

type ProductoCarga = {
  id: string;
  nombre: string;
  cantidad: number | null;
  solicitada?: number | null;
  enviada?: number | null;
  importe: number | null;
  confirmado: boolean;
};

type MetaProductoCarga = Parameters<typeof referenciaHistoricaComponente>[0] & {
  id: string;
  pedido_id: string;
  nombre_presentacion_snapshot: string | null;
  unidad_snapshot: string;
};

type ProductoCargaVisible = ProductoCarga & {
  presentacion: string | null;
  unidad: string | null;
  modo: ModoCantidadSnapshot | null;
  referencia: ReturnType<typeof referenciaHistoricaComponente>;
};

export type CargaJornada = {
  estado: "preparacion" | "lista" | "en_ruta" | "cerrada";
  salida_en?: string | null;
  version: number;
  pedidos: {
    id: string;
    numero: string;
    cliente: string;
    estado: string;
    incluido: boolean | null;
    motivo: string | null;
    pendientes: number;
    productos: ProductoCarga[];
    productosComerciales?: ReturnType<typeof agruparProductosPedido<ProductoCargaVisible>>;
  }[];
  historial: { version: number; actor: string; actorNombre?: string; accionDescripcion?: string; instante: string; solicitud: { accion: string; motivo: string | null } }[];
};

export async function leerCargaJornada(fecha: string, incluirProductosComerciales = false): Promise<CargaJornada> {
  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase.rpc("leer_carga_jornada", { p_fecha: fecha });
  if (error) throw new Error("No se pudo leer la carga de la jornada. Comprueba las migraciones pendientes.");
  const carga = data as CargaJornada;
  const nombreResponsable = await obtenerNombresResponsables(carga.historial.map(h => responsableCarga(h.actor, h.solicitud.accion)));
  for (const h of carga.historial) { h.actorNombre = nombreResponsable(responsableCarga(h.actor, h.solicitud.accion)); h.accionDescripcion = describirAccionRuta(h.solicitud.accion); }
  if (incluirProductosComerciales) {
    const intentos = carga.pedidos.some(p => p.estado === "entregado" || p.estado === "entrega_fallida")
      ? await leerEvidenciaIntentos(fecha, null) : null;
    // La jornada cerrada conserva sus líneas y cantidades originales en la RPC.
    // La lectura por ID completa sólo los metadatos históricos de esas líneas.
    const ids = [...new Set(carga.pedidos.flatMap(pedido => pedido.productos.map(item => item.id)))];
    const { data: filas } = await leerPorIds(ids, (lote, desde, hasta) => supabase.from("items_pedido")
      .select("id,pedido_id,nombre_presentacion_snapshot,unidad_snapshot,modo_cantidad_snapshot,producto_id,presentacion_producto_id,pedido_promocion_id,promocion_version_id,promocion_componente_id,promocion_total_original_clp:promocion_total_original_clp::text")
      .in("id", lote).order("id").range(desde, hasta)
      .overrideTypes<MetaProductoCarga[], { merge: false }>());
    const porItem = new Map(filas.map(item => [item.id, item]));
    const porPedido = await obtenerPromocionesHistoricasPorPedido(supabase, [
      ...new Set(filas.filter(item => item.pedido_promocion_id).map(item => item.pedido_id)),
    ]);
    for (const pedido of carga.pedidos) {
      const candidatos = intentos?.filter(i => i.pedido_id === pedido.id && i.estado === pedido.estado) ?? [];
      const intento = candidatos.length === 1 ? candidatos[0] : null;
      const terminal = pedido.estado === "entregado" || pedido.estado === "entrega_fallida";
      const lineas = new Map(intento?.lineas.map(linea => [linea.id, linea]));
      const items = pedido.productos.map(item => {
        const evidencia = lineas.get(item.id);
        const fila = porItem.get(item.id);
        return {
          ...item,
          ...(terminal ? {
            solicitada: evidencia?.pedida == null ? item.solicitada : Number(evidencia.pedida),
            cantidad: evidencia?.preparada == null ? carga.estado === "cerrada" ? item.cantidad : null : Number(evidencia.preparada),
            enviada: evidencia?.enviada == null ? carga.estado === "cerrada" ? item.enviada : null : Number(evidencia.enviada),
            importe: evidencia?.importe_enviado == null ? carga.estado === "cerrada" ? item.importe : null : Number(evidencia.importe_enviado),
          } : {}),
          presentacion: fila?.nombre_presentacion_snapshot ?? null,
          unidad: fila?.unidad_snapshot ?? null,
          modo: fila?.modo_cantidad_snapshot ?? null,
          referencia: fila?.pedido_id === pedido.id ? referenciaHistoricaComponente(fila) : null,
        };
      });
      const grupos = porPedido.get(pedido.id) ?? [];
      const gruposVisibles = new Set(items.flatMap(item => item.referencia ? [item.referencia.grupoId] : []));
      pedido.productosComerciales = agruparProductosPedido(items, grupos.filter(grupo => gruposVisibles.has(grupo.id)));
    }
  }
  return carga;
}
