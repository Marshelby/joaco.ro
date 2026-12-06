import "server-only";

import { cache } from "react";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";

export type LineaIntento = {
  id: string;
  nombre: string | null;
  presentacion: string | null;
  unidad: string | null;
  pedida: string | null;
  preparada: string | null;
  enviada: string | null;
  entregada: string | null;
  pactado: string | null;
  importe_enviado: string | null;
  efectivo: string | null;
  grupo: string | null;
  version_promocion: string | null;
  componente: string | null;
};

export type EvidenciaIntento = {
  id: string;
  pedido_id: string;
  numero: string | null;
  version: number;
  instante: string;
  jornada: string | null;
  ruta: string | null;
  evento_salida: string | null;
  clave_salida: string | null;
  clave_evento: string;
  clave_resultado_ruta: string | null;
  clave_cierre: string | null;
  cerrada_en: string | null;
  estado: "entregado" | "entrega_fallida";
  motivo: string | null;
  observaciones: string | null;
  origen: string | null;
  total_pactado: number | null;
  total_efectivo: number | null;
  lineas: LineaIntento[];
};

export const leerEvidenciaIntentos = cache(async (fecha: string | null, pedidoId: string | null) => {
  const db = await crearClienteSupabaseServidor();
  const { data, error } = await db.rpc("leer_evidencia_intentos_admin", {
    p_fecha: fecha,
    p_pedido_id: pedidoId,
  }).overrideTypes<EvidenciaIntento[], { merge: false }>();
  if (error) {
    if (["PGRST202", "42883"].includes(error.code)) return null;
    throw error;
  }
  return Array.isArray(data) ? data : null;
});
