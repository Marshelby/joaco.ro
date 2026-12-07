import { cache } from "react";

import { obtenerResultadosEntrega, type ResultadoEntrega } from "@/lib/admin/resultado-entrega";
import { exigirSesionAdmin } from "@/lib/admin/sesion";
import { leerContextoEntrega, responsableObservacion, type ContextoEntrega } from "@/lib/admin/entrega-contexto";
import { obtenerUltimosFallosEntrega } from "@/lib/admin/intentos-entrega";
import { obtenerNombresResponsables, responsableAdmin } from "@/lib/admin/responsables";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import { hoySantiago } from "@/lib/operational-date";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";
import type { ModoCantidadSnapshot, PreparacionEstado } from "@/lib/order-preparation";
import type { MetodoPagoPrevisto } from "@/lib/payment-intent";

import { agruparProductosPedido, type PromocionHistoricaPedido, type ReferenciaComponentePedido } from "@/lib/admin/pedido-promociones-historicas";

export type EstadoPedidoAdmin = "recibido" | "en_revision" | "confirmado" | "programado" | "preparando" | "listo_despacho" | "en_reparto" | "entregado" | "entrega_fallida" | "cancelado";

export type PedidoAdminListado = {
  id: string;
  numeroPedido: string;
  nombreClienteSnapshot: string;
  canalOrigen: string | null;
  nombreUbicacionSnapshot: string | null;
  estado: EstadoPedidoAdmin;
  total: number;
  fechaCreacion: string;
  ventaReconocidaEn: string | null;
  fechaEntrega: string | null;
  preparacionEstado: PreparacionEstado | null;
  subtotalFinal: number | null;
  totalFinal: number | null;
};

export type ItemPedidoAdmin = {
  id: string;
  nombreProductoSnapshot: string;
  nombrePresentacionSnapshot: string | null;
  unidadSnapshot: string;
  rutaImagen: string | null;
  cantidad: number;
  precioFinalUnitarioSnapshot: number;
  totalLinea: number;
};

export type ItemPreparacionPedidoAdmin = {
  id: string;
  pedidoId: string;
  nombreProducto: string;
  rutaImagen?: string | null;
  nombrePresentacion: string | null;
  unidad: string;
  cantidad: number;
  modoCantidadSnapshot: ModoCantidadSnapshot | null;
  cantidadPreparada: number | null;
  confirmadoExplicito: boolean;
  importeOriginal: number;
  precioUnitarioHistorico?: number;
  totalFinalAdministrativo?: number | null;
  importeCalculado?: string | null;
  referencia?: ReferenciaComponentePedido & { totalAsignado: string };
  importeOperativo: number | null;
  cantidadFaltante: number;
  motivoFaltante: string | null;
  tieneFaltante: boolean;
};

export type RevisionPreparacion = { version: number; actor_id: string; actorNombre?: string; fecha: string; item_pedido_id: string | null; motivo: string; valores_anteriores: Record<string, unknown>; valores_nuevos: Record<string, unknown> };

export type PedidoEntregaAdmin = PedidoAdminListado & {
  costoEntrega: number | null;
  descuento: number | null;
  contextoEntrega: ContextoEntrega;
  falloEntrega?: { motivo: string | null; observaciones: string | null; fecha: string | null; actor: string } | null;
  resultadoEntrega: ResultadoEntrega | null;
  versionPreparacion: number;
  historialPreparacion: RevisionPreparacion[];
  importeOperativoPreparacion: number | null;
  clienteId: string | null;
  destinatarioEntrega: string | null;
  direccionEntregaSnapshot: string | null;
  telefonoContactoEntregaSnapshot: string | null;
  telefonoClienteSnapshot: string | null;
  zonaEntrega: string | null;
  items: readonly ItemPreparacionPedidoAdmin[];
  productosPreparacion?: ReturnType<typeof agruparProductosPedido<ItemPreparacionPedidoAdmin>>;
};

export type ResumenProductoEntrega = {
  clave: string;
  producto: string;
  presentacion: string | null;
  unidad: string;
  cantidadTotal: number;
};

export type DetalleEntregaAdmin = {
  fecha: string;
  pedidos: readonly PedidoEntregaAdmin[];
  resumenProductos: readonly ResumenProductoEntrega[];
  total: number;
  cantidadClientes: number;
  resumenFaltantes: readonly ResumenProductoEntrega[];
};

export type PedidoAdminDetalle = PedidoAdminListado & {
  clienteId: string | null;
  versionAceptacion: string | null;
  historialPrecios: readonly AjustePrecioPedidoAdmin[] | null;
  telefonoClienteSnapshot: string | null;
  emailClienteSnapshot: string | null;
  direccionSnapshot: string | null;
  comunaSnapshot: string | null;
  regionSnapshot: string | null;
  referenciaDireccionSnapshot: string | null;
  destinatarioEntrega: string | null;
  telefonoContactoEntrega: string | null;
  zonaEntrega: string | null;
  latitudEntrega: number | null;
  longitudEntrega: number | null;
  subtotal: number;
  costoEntrega: number;
  descuento: number;
  metodosPagoPrevistos: readonly MetodoPagoPrevisto[] | null;
  observacionGeneral: string | null;
  items: readonly ItemPedidoAdmin[];
  productosComerciales: {
    normales: ItemPedidoAdmin[];
    promociones: PromocionHistoricaPedido[];
  };
};

export type AjustePrecioPedidoAdmin = {
  itemPedidoId: string;
  precioReferencia: number;
  precioAplicado: number | null;
  totalOriginal: number | null;
  totalAplicado: number | null;
  motivo: string;
  administradorId: string;
  administradorNombre: string;
  fechaAutorizacion: string;
};

type PedidoListadoFila = {
  id: string;
  numero_pedido: string;
  nombre_cliente_snapshot: string;
  canal_origen?: string | null;
  nombre_ubicacion_snapshot?: string | null;
  estado: EstadoPedidoAdmin;
  total: number | string;
  fecha_creacion: string;
  venta_reconocida_en: string | null;
  fecha_entrega: string | null;
  preparacion_estado: PreparacionEstado | null;
  subtotal_final: number | string | null;
  total_final: number | string | null;
};

type ItemPedidoFila = {
  id: string;
  nombre_producto_snapshot: string;
  nombre_presentacion_snapshot: string | null;
  unidad_snapshot: string;
  productos: { ruta_imagen: string | null } | null;
  cantidad: number | string;
  precio_final_unitario_snapshot: number | string;
  total_linea: number | string;
  producto_id?: string | null;
  presentacion_producto_id?: string | null;
  pedido_promocion_id?: string | null;
  promocion_version_id?: string | null;
  promocion_componente_id?: string | null;
  promocion_total_original_clp?: number | string | null;
  modo_cantidad_snapshot?: ModoCantidadSnapshot | null;
};

type PedidoEntregaFila = PedidoListadoFila & {
  costo_entrega: number | string | null;
  descuento: number | string | null;
  direccion_snapshot: string | null;
  comuna_snapshot: string | null;
  cliente_id: string | null;
  destinatario_entrega_snapshot: string | null;
  telefono_contacto_entrega_snapshot: string | null;
  telefono_cliente_snapshot: string | null;
  zona_entrega_snapshot: string | null;
};

type ItemPedidoEntregaFila = {
  productos?: ItemPedidoFila["productos"];
  pedido_promocion_id: string | null;
  promocion_version_id: string | null;
  promocion_componente_id: string | null;
  promocion_total_original_clp: string | null;
  id: string;
  pedido_id: string;
  producto_id: string | null;
  presentacion_producto_id: string | null;
  nombre_producto_snapshot: string;
  nombre_presentacion_snapshot: string | null;
  unidad_snapshot: string;
  cantidad: number | string;
  modo_cantidad_snapshot: ModoCantidadSnapshot | null;
  total_linea: number | string;
  precio_final_unitario_snapshot: number | string;
  total_final_administrativo: number | string | null;
};

type PreparacionItemFila = {
  confirmado_explicito: boolean;
  importe_linea_operativo: number | string | null;
  item_pedido_id: string;
  cantidad_preparada: number | string | null;
  motivo_faltante: string | null;
};

export type ItemParaConsolidarEntrega = Pick<
  ItemPedidoEntregaFila,
  "producto_id" | "presentacion_producto_id" | "nombre_producto_snapshot" | "nombre_presentacion_snapshot" | "unidad_snapshot" | "cantidad"
>;

type PedidoDetalleFila = PedidoListadoFila & {
  cliente_id: string | null;
  fecha_actualizacion?: string;
  telefono_cliente_snapshot: string | null;
  email_cliente_snapshot: string | null;
  direccion_snapshot: string | null;
  comuna_snapshot: string | null;
  region_snapshot: string | null;
  referencia_direccion_snapshot: string | null;
  destinatario_entrega_snapshot: string | null;
  telefono_contacto_entrega_snapshot: string | null;
  zona_entrega_snapshot: string | null;
  latitud_entrega_snapshot: number | string | null;
  longitud_entrega_snapshot: number | string | null;
  subtotal: number | string;
  costo_entrega: number | string;
  descuento: number | string;
  metodos_pago_previstos: string[] | null;
  observacion_general: string | null;
  items_pedido: ItemPedidoFila[];
};

function mapPedidoListado(fila: PedidoListadoFila): PedidoAdminListado {
  return {
    id: fila.id,
    numeroPedido: fila.numero_pedido,
    nombreClienteSnapshot: fila.nombre_cliente_snapshot,
    canalOrigen: fila.canal_origen ?? null,
    nombreUbicacionSnapshot: fila.nombre_ubicacion_snapshot ?? null,
    estado: fila.estado,
    total: Number(fila.total),
    fechaCreacion: fila.fecha_creacion,
    ventaReconocidaEn: fila.venta_reconocida_en,
    fechaEntrega: fila.fecha_entrega,
    preparacionEstado: fila.preparacion_estado,
    subtotalFinal: fila.subtotal_final === null ? null : Number(fila.subtotal_final),
    totalFinal: fila.total_final === null ? null : Number(fila.total_final),
  };
}

export const obtenerFechaLocalActual = hoySantiago;

function esEstadoIncluidoEnEntrega(estado: EstadoPedidoAdmin) {
  return estado !== "cancelado";
}

export function consolidarItemsEntrega(items: readonly ItemParaConsolidarEntrega[]): ResumenProductoEntrega[] {
  const resumen = new Map<string, Omit<ResumenProductoEntrega, "cantidadTotal"> & { milesimas: bigint }>();

  for (const item of items) {
    const claveProducto = item.producto_id ?? `snapshot-producto:${item.nombre_producto_snapshot}`;
    const clavePresentacion = item.presentacion_producto_id ?? `snapshot-presentacion:${item.nombre_presentacion_snapshot ?? ""}`;
    const clave = `${claveProducto}|${clavePresentacion}|${item.unidad_snapshot}`;
    const existente = resumen.get(clave) ?? {
      clave,
      producto: item.nombre_producto_snapshot,
      presentacion: item.nombre_presentacion_snapshot,
      unidad: item.unidad_snapshot,
      milesimas: BigInt(0),
    };
    existente.milesimas += BigInt(Math.round(Number(item.cantidad) * 1000));
    resumen.set(clave, existente);
  }

  return [...resumen.values()].map(({ milesimas, ...producto }) => ({
    ...producto, cantidadTotal: Number(milesimas) / 1000,
  })).sort((a, b) =>
    a.producto.localeCompare(b.producto, "es-CL") || (a.presentacion ?? "").localeCompare(b.presentacion ?? "", "es-CL"),
  );
}

// Cada página usa un orden total estable. Avanzar por filas recibidas también
// tolera un max_rows del API inferior al tamaño solicitado; sólo termina al vacío.
async function leerCompleto<T>(pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const data: T[] = [];
  for (;;) {
    const respuesta = await pagina(data.length, data.length + 199);
    if (respuesta.error) throw respuesta.error;
    if (!respuesta.data?.length) return { data, error: null };
    data.push(...respuesta.data);
  }
}

// Acotar IN evita URLs enormes; cada lote se pagina aunque tenga muchas líneas.
export async function leerPorIds<T>(ids: string[], pagina: (ids: string[], desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const data: T[] = [];
  for (let inicio = 0; inicio < ids.length; inicio += 100) {
    const lote = ids.slice(inicio, inicio + 100);
    const resultado = await leerCompleto((desde, hasta) => pagina(lote, desde, hasta));
    data.push(...resultado.data);
  }
  return { data, error: null };
}

// La columna puede no estar desplegada: sólo ese error admite fallback.
// No reconstruir snapshots desde direcciones actuales.
async function obtenerUbicacionesSnapshot(supabase: Awaited<ReturnType<typeof crearClienteSupabaseServidor>>, ids: string[]) {
  const ubicaciones = new Map<string, string | null>();
  if (ids.length === 0) return ubicaciones;
  const { data } = await leerPorIds(ids, (lote, desde, hasta) => supabase.from("pedidos").select("id,nombre_ubicacion_snapshot").in("id", lote).order("id").range(desde, hasta)).catch((error: { code: string; message: string }) => {
    if (["42703", "PGRST204"].includes(error.code) && error.message.includes("nombre_ubicacion_snapshot")) return { data: [], error: null };
    throw error;
  });
  for (const fila of data ?? []) ubicaciones.set(fila.id, fila.nombre_ubicacion_snapshot);
  return ubicaciones;
}

async function obtenerHistorialPreciosAdministrativos(supabase: Awaited<ReturnType<typeof crearClienteSupabaseServidor>>, itemIds: string[]): Promise<AjustePrecioPedidoAdmin[] | null> {
  if (itemIds.length === 0) return [];
  const { data: admin, error: errorAdmin } = await supabase.rpc("es_admin");
  if (errorAdmin) throw errorAdmin;
  if (admin !== true) throw new Error("NO_AUTORIZADO");
  const { data } = await leerPorIds(itemIds, (lote, desde, hasta) => supabase.from("auditoria_precios_pedido_administrativo")
    .select("*")
    .in("item_pedido_id", lote)
    .order("fecha_autorizacion", { ascending: false })
    .order("item_pedido_id").range(desde, hasta)).catch((error: { code: string }) => {
      if (["42P01", "PGRST205"].includes(error.code)) return { data: null, error: null };
      throw error;
    });
  if (data === null) return null;
  const nombre = await obtenerNombresResponsables(data.map(fila => responsableAdmin(fila.administrador_id)));
  return data.map((fila) => ({
    itemPedidoId: fila.item_pedido_id,
    precioReferencia: Number(fila.precio_referencia),
    precioAplicado: fila.precio_aplicado == null ? null : Number(fila.precio_aplicado),
    totalOriginal: fila.total_original == null ? null : Number(fila.total_original),
    totalAplicado: fila.total_aplicado == null ? null : Number(fila.total_aplicado),
    motivo: fila.motivo,
    administradorId: fila.administrador_id,
    administradorNombre: nombre(responsableAdmin(fila.administrador_id)),
    fechaAutorizacion: fila.fecha_autorizacion,
  }));
}

const estadoRecibido = "recibido";

export async function obtenerPedidosAdmin(soloRecibidos: boolean) {
  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await leerCompleto((desde, hasta) => {
    let consulta = supabase.from("pedidos")
      .select("id,numero_pedido,nombre_cliente_snapshot,canal_origen,estado,total,fecha_creacion,venta_reconocida_en,fecha_entrega,preparacion_estado,subtotal_final,total_final")
      .order("fecha_creacion", { ascending: false }).order("id");
    if (soloRecibidos) consulta = consulta.eq("estado", estadoRecibido);
    return consulta.range(desde, hasta);
  });
  if (error) throw error;
  const filas = (data ?? []) as PedidoListadoFila[];
  const ids = filas.map((fila) => fila.id);
  const [ubicaciones, { data: grupos }] = await Promise.all([
    obtenerUbicacionesSnapshot(supabase, ids),
    leerPorIds(ids, (lote, desde, hasta) => supabase.from("pedido_promociones")
      .select("id,pedido_id").in("pedido_id", lote).order("id").range(desde, hasta)),
  ]);
  const gruposPorPedido = new Map<string, number>();
  for (const grupo of grupos) {
    gruposPorPedido.set(grupo.pedido_id, (gruposPorPedido.get(grupo.pedido_id) ?? 0) + 1);
  }
  return filas.map((fila) => ({
    ...mapPedidoListado({ ...fila, nombre_ubicacion_snapshot: ubicaciones.get(fila.id) }),
    cantidadPromociones: gruposPorPedido.get(fila.id) ?? 0,
  }));
}

export const obtenerCantidadPedidosRecibidos = cache(async () => {
  const supabase = await exigirSesionAdmin();
  const { count, error } = await supabase.from("pedidos").select("id", { count: "exact", head: true }).eq("estado", estadoRecibido);
  if (error) throw error;
  return count ?? 0;
});

export async function obtenerDetalleEntregaAdmin(fecha: string, incluirFotos = false): Promise<DetalleEntregaAdmin> {
  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await leerCompleto((desde, hasta) => supabase
    .from("pedidos")
    .select("id,numero_pedido,nombre_cliente_snapshot,estado,total,fecha_creacion,venta_reconocida_en,fecha_entrega,preparacion_estado,subtotal_final,total_final,costo_entrega,descuento,cliente_id,destinatario_entrega_snapshot,telefono_contacto_entrega_snapshot,telefono_cliente_snapshot,zona_entrega_snapshot,direccion_snapshot,comuna_snapshot")
    .eq("fecha_entrega", fecha)
    .neq("estado", "cancelado")
    .order("fecha_creacion", { ascending: true }).order("id").range(desde, hasta));

  if (error) throw error;

  const filas = ((data ?? []) as PedidoEntregaFila[]).filter((pedido) => esEstadoIncluidoEnEntrega(pedido.estado));
  const ubicaciones = await obtenerUbicacionesSnapshot(supabase, filas.map((pedido) => pedido.id));
  const pedidos: PedidoEntregaAdmin[] = filas.map((pedido) => ({
    ...mapPedidoListado({ ...pedido, nombre_ubicacion_snapshot: ubicaciones.get(pedido.id) }),
    costoEntrega: pedido.costo_entrega == null ? null : Number(pedido.costo_entrega),
    descuento: pedido.descuento == null ? null : Number(pedido.descuento),
    clienteId: pedido.cliente_id,
    destinatarioEntrega: pedido.destinatario_entrega_snapshot,
    direccionEntregaSnapshot: [pedido.direccion_snapshot, pedido.comuna_snapshot].filter(Boolean).join(", ") || null,
    telefonoContactoEntregaSnapshot: pedido.telefono_contacto_entrega_snapshot,
    telefonoClienteSnapshot: pedido.telefono_cliente_snapshot,
    zonaEntrega: pedido.zona_entrega_snapshot,
    versionPreparacion: 0,
    historialPreparacion: [],
    importeOperativoPreparacion: null,
    resultadoEntrega: null,
    contextoEntrega: { disponible: false, observacion: null, salida: null, venta: null },
    items: [],
  }));
  const importesCalculados = new Map<string, string | null>();
  const [resultadosEntrega, fallos] = await Promise.all([
    obtenerResultadosEntrega(pedidos.filter(p => p.estado === "entregado").map(p => p.id)),
    obtenerUltimosFallosEntrega(pedidos.filter(p => p.estado === "entrega_fallida").map(p => p.id)),
    Promise.all(pedidos.map(async (pedido) => {
      const { data: meta, error: errorMeta } = await supabase.rpc("leer_preparacion_explicita", { p_pedido_id: pedido.id });
      if (errorMeta) throw errorMeta;
      for (const [id, importe] of Object.entries(meta.importes ?? {})) importesCalculados.set(id, importe === null ? null : String(importe));
      pedido.contextoEntrega = await leerContextoEntrega(pedido.id, fecha, pedido.estado);
      pedido.versionPreparacion = Number(meta.version);
      pedido.historialPreparacion = meta.historial as RevisionPreparacion[];
      pedido.importeOperativoPreparacion = meta.importe_operativo === null ? null : Number(meta.importe_operativo);
    })),
  ]);
  const nombreResponsable = await obtenerNombresResponsables(pedidos.flatMap(p => [
    ...p.historialPreparacion.map(h => responsableAdmin(h.actor_id)),
    responsableObservacion(p.contextoEntrega.observacion, resultadosEntrega[p.id]),
  ]));
  for (const pedido of pedidos) {
    pedido.resultadoEntrega = resultadosEntrega[pedido.id] ?? null;
    const observacion = pedido.contextoEntrega.observacion;
    if (observacion) pedido.contextoEntrega = {
      ...pedido.contextoEntrega, observacion: { ...observacion, autor: nombreResponsable(responsableObservacion(observacion, resultadosEntrega[pedido.id])) },
    };
    const fallo = fallos.get(pedido.id);
    const sinStock = fallo && pedido.historialPreparacion.find(h =>
      h.valores_nuevos.origen === "sin_stock_pre_despacho" && fallo.actorId === h.actor_id && fallo.version === h.version);
    pedido.falloEntrega = fallo && sinStock
      ? { ...fallo, actor: nombreResponsable(responsableAdmin(sinStock.actor_id)) } : fallo ?? null;
    for (const h of pedido.historialPreparacion) h.actorNombre = nombreResponsable(responsableAdmin(h.actor_id));
  }
  const idsPedidos = pedidos.map((pedido) => pedido.id);

  let resumenProductos: readonly ResumenProductoEntrega[] = [];
  let resumenFaltantes: readonly ResumenProductoEntrega[] = [];
  if (idsPedidos.length > 0) {
    const { data: filasItems } = await leerPorIds(idsPedidos, (lote, desde, hasta) => supabase
      .from("items_pedido")
      .select(`id,pedido_id,producto_id,presentacion_producto_id,nombre_producto_snapshot,nombre_presentacion_snapshot,unidad_snapshot,cantidad,modo_cantidad_snapshot,total_linea:total_linea::text,precio_final_unitario_snapshot,total_final_administrativo,pedido_promocion_id,promocion_version_id,promocion_componente_id,promocion_total_original_clp:promocion_total_original_clp::text${incluirFotos ? ",productos(ruta_imagen)" : ""}`)
      .in("pedido_id", lote)
      .order("fecha_creacion", { ascending: true })
      .order("id", { ascending: true }).range(desde, hasta)
      .overrideTypes<ItemPedidoEntregaFila[], { merge: false }>());
    const preparacionPorItem = await obtenerPreparacionItems(supabase, filasItems.map(item => item.id));

    const pedidosPromocionales = [...new Set(filasItems.filter(item => item.pedido_promocion_id !== null).map(item => item.pedido_id))];
    const gruposPorPedido = await obtenerPromocionesHistoricasPorPedido(supabase, pedidosPromocionales);
    const itemsPorPedido = new Map<string, ItemPreparacionPedidoAdmin[]>();
    for (const item of filasItems) {
      const preparacion = preparacionPorItem.get(item.id);
      const cantidadPreparada = preparacion?.cantidad_preparada == null ? null : Number(preparacion.cantidad_preparada);
      const itemPreparacion: ItemPreparacionPedidoAdmin = {
        id: item.id,
        pedidoId: item.pedido_id,
        nombreProducto: item.nombre_producto_snapshot,
        nombrePresentacion: item.nombre_presentacion_snapshot,
        unidad: item.unidad_snapshot,
        cantidad: Number(item.cantidad),
        modoCantidadSnapshot: item.modo_cantidad_snapshot,
        cantidadPreparada,
        confirmadoExplicito: preparacion?.confirmado_explicito ?? false,
        importeOriginal: Number(item.total_linea),
        precioUnitarioHistorico: item.precio_final_unitario_snapshot == null ? undefined : Number(item.precio_final_unitario_snapshot),
        totalFinalAdministrativo: item.total_final_administrativo === null ? null : Number(item.total_final_administrativo),
        importeCalculado: importesCalculados.get(item.id),
        importeOperativo: preparacion?.confirmado_explicito && preparacion.importe_linea_operativo !== null ? Number(preparacion.importe_linea_operativo) : null,
        cantidadFaltante: Number(item.cantidad) - (cantidadPreparada ?? Number(item.cantidad)),
        motivoFaltante: preparacion?.motivo_faltante ?? null,
        tieneFaltante: cantidadPreparada !== null && cantidadPreparada < Number(item.cantidad),
      };
      if (incluirFotos) itemPreparacion.rutaImagen = item.productos?.ruta_imagen ?? null;
      const referencia = referenciaHistoricaComponente(item);
      if (referencia) itemPreparacion.referencia = { ...referencia, totalAsignado: String(item.total_linea) };
      const itemsPedido = itemsPorPedido.get(item.pedido_id) ?? [];
      itemsPedido.push(itemPreparacion);
      itemsPorPedido.set(item.pedido_id, itemsPedido);

    }

    // Necesidades y compras usan las mismas líneas físicas, incluidas las promocionales.
    resumenProductos = consolidarItemsEntrega(filasItems);

    for (const pedido of pedidos) {
      pedido.items = itemsPorPedido.get(pedido.id) ?? [];
      const grupos = gruposPorPedido.get(pedido.id);
      if (pedido.items.some(item => item.referencia)) pedido.productosPreparacion = agruparProductosPedido(pedido.items, grupos ?? []);
    }
    const faltantesPorItem = new Map(pedidos.flatMap(pedido => pedido.preparacionEstado === "incompleta"
      ? pedido.items.filter(item => item.tieneFaltante).map(item => [item.id, item.cantidadFaltante] as const)
      : []));
    resumenFaltantes = consolidarItemsEntrega(filasItems.flatMap(item => {
      const cantidad = faltantesPorItem.get(item.id);
      return cantidad === undefined ? [] : [{ ...item, cantidad }];
    }));
  }

  return {
    fecha,
    pedidos,
    resumenProductos,
    total: pedidos.reduce((acumulado, pedido) => acumulado + (pedido.totalFinal ?? pedido.total), 0),
    cantidadClientes: new Set(filas.flatMap((pedido) => pedido.cliente_id ? [pedido.cliente_id] : [])).size,
    resumenFaltantes,
  };
}

export async function obtenerPreparacionItems(
  supabase: Awaited<ReturnType<typeof crearClienteSupabaseServidor>>,
  ids: string[],
) {
  const { data } = await leerPorIds(ids, (lote, desde, hasta) => supabase.from("preparacion_items_pedido")
    .select("item_pedido_id,cantidad_preparada,motivo_faltante,confirmado_explicito,importe_linea_operativo")
    .in("item_pedido_id", lote).order("item_pedido_id").range(desde, hasta)
    .overrideTypes<PreparacionItemFila[], { merge: false }>());
  return new Map(data.map(item => [item.item_pedido_id, item]));
}

export function referenciaHistoricaComponente(item: Pick<ItemPedidoFila,
  "pedido_promocion_id" | "promocion_version_id" | "promocion_componente_id" |
  "producto_id" | "presentacion_producto_id" | "modo_cantidad_snapshot" | "promocion_total_original_clp"
>): ReferenciaComponentePedido | null {
  if (!item.pedido_promocion_id) return null;
  if (!item.promocion_version_id || !item.promocion_componente_id || item.promocion_total_original_clp == null) {
    throw new Error("La línea promocional tiene referencias históricas incompletas.");
  }
  return {
    grupoId: item.pedido_promocion_id,
    versionId: item.promocion_version_id,
    componenteId: item.promocion_componente_id,
    productoId: item.producto_id ?? null,
    presentacionId: item.presentacion_producto_id ?? null,
    modoCantidad: item.modo_cantidad_snapshot ?? null,
    totalOriginal: BigInt(item.promocion_total_original_clp),
  };
}

export async function pedidoTienePromociones(
  supabase: Awaited<ReturnType<typeof crearClienteSupabaseServidor>>,
  pedidoId: string,
) {
  const { data, error } = await supabase.from("pedido_promociones")
    .select("id").eq("pedido_id", pedidoId).limit(1);
  if (error || !data) throw new Error("No fue posible verificar las promociones del pedido.");
  return data.length > 0;
}

export async function obtenerPromocionesHistoricasPorPedido(
  supabase: Awaited<ReturnType<typeof crearClienteSupabaseServidor>>,
  pedidos: string[],
) {
  const { data: grupos } = await leerPorIds(pedidos, (lote, desde, hasta) => supabase.from("pedido_promociones")
    .select("id,pedido_id,promocion_version_id,unidades,original:total_original_clp::text,pactado:total_promocional_clp::text")
    .in("pedido_id", lote).order("creada_en").order("id").range(desde, hasta));
  const versionIds = [...new Set<string>(grupos.map((grupo) => grupo.promocion_version_id))];
  const { data: versiones } = await leerPorIds(versionIds, (lote, desde, hasta) => supabase.from("promocion_versiones")
    .select("id,nombre,numero").in("id", lote).order("id").range(desde, hasta));
  const porId = new Map(versiones.map((version) => [version.id, version]));

  const porPedido = new Map<string, Omit<PromocionHistoricaPedido, "componentes">[]>();
  for (const grupo of grupos) {
    const version = porId.get(grupo.promocion_version_id);
    if (!version) throw new Error("No fue posible recuperar la versión histórica de la promoción.");
    const unidades = Number(grupo.unidades);
    const subtotal = BigInt(grupo.pactado);
    const promociones = porPedido.get(grupo.pedido_id) ?? [];
    promociones.push({
      id: grupo.id, versionId: version.id, numeroVersion: version.numero, nombre: version.nombre,
      unidades, subtotal, precioPack: subtotal / BigInt(unidades), ahorro: BigInt(grupo.original) - subtotal,
    });
    porPedido.set(grupo.pedido_id, promociones);
  }
  return porPedido;
}

export async function obtenerPedidoAdmin(id: string, incluirPromociones = false): Promise<PedidoAdminDetalle | null> {
  const supabase = await crearClienteSupabaseServidor();
  const columnasPedido = "id,numero_pedido,nombre_cliente_snapshot,estado,total,fecha_creacion,venta_reconocida_en,fecha_entrega,preparacion_estado,subtotal_final,total_final,cliente_id,canal_origen,telefono_cliente_snapshot,email_cliente_snapshot,direccion_snapshot,comuna_snapshot,region_snapshot,referencia_direccion_snapshot,destinatario_entrega_snapshot,telefono_contacto_entrega_snapshot,zona_entrega_snapshot,latitud_entrega_snapshot,longitud_entrega_snapshot,subtotal,costo_entrega,descuento,metodos_pago_previstos,observacion_general";
  const { data, error } = await supabase
    .from("pedidos")
    .select(incluirPromociones ? `${columnasPedido},fecha_actualizacion` : columnasPedido)
    .eq("id", id)
    .maybeSingle()
    .overrideTypes<Omit<PedidoDetalleFila, "items_pedido">, { merge: false }>();

  if (error) throw error;
  if (!data) return null;

  const columnas = "id,nombre_producto_snapshot,nombre_presentacion_snapshot,unidad_snapshot,cantidad,precio_final_unitario_snapshot,total_linea,productos(ruta_imagen)";
  const referencias = "producto_id,presentacion_producto_id,pedido_promocion_id,promocion_version_id,promocion_componente_id,promocion_total_original_clp:promocion_total_original_clp::text,modo_cantidad_snapshot";
  const [{ data: items }, grupos] = await Promise.all([
    leerCompleto((desde, hasta) => supabase.from("items_pedido")
      .select(incluirPromociones ? `${columnas},${referencias}` : columnas)
      .eq("pedido_id", id).order("id").range(desde, hasta)
      .overrideTypes<ItemPedidoFila[], { merge: false }>()),
    incluirPromociones ? obtenerPromocionesHistoricasPorPedido(supabase, [id]).then(porPedido => porPedido.get(id) ?? []) : [],
  ]);
  const fila: PedidoDetalleFila = { ...data, items_pedido: items };
  const [ubicaciones, historialPrecios] = await Promise.all([
    obtenerUbicacionesSnapshot(supabase, [fila.id]),
    obtenerHistorialPreciosAdministrativos(supabase, (fila.items_pedido ?? []).map((item) => item.id)),
  ]);
  const itemsDetalle = fila.items_pedido.map((item) => {
    const referencia = referenciaHistoricaComponente(item);
    return {
      id: item.id,
      nombreProductoSnapshot: item.nombre_producto_snapshot,
      nombrePresentacionSnapshot: item.nombre_presentacion_snapshot,
      unidadSnapshot: item.unidad_snapshot,
      rutaImagen: item.productos?.ruta_imagen ?? null,
      cantidad: Number(item.cantidad),
      precioFinalUnitarioSnapshot: Number(item.precio_final_unitario_snapshot),
      totalLinea: Number(item.total_linea),
      referencia,
    };
  });
  return {
    ...mapPedidoListado(fila),
    nombreUbicacionSnapshot: ubicaciones.get(fila.id) ?? null,
    clienteId: fila.cliente_id,
    versionAceptacion: fila.fecha_actualizacion ?? null,
    historialPrecios,
    telefonoClienteSnapshot: fila.telefono_cliente_snapshot,
    emailClienteSnapshot: fila.email_cliente_snapshot,
    direccionSnapshot: fila.direccion_snapshot,
    comunaSnapshot: fila.comuna_snapshot,
    regionSnapshot: fila.region_snapshot,
    referenciaDireccionSnapshot: fila.referencia_direccion_snapshot,
    destinatarioEntrega: fila.destinatario_entrega_snapshot,
    telefonoContactoEntrega: fila.telefono_contacto_entrega_snapshot,
    zonaEntrega: fila.zona_entrega_snapshot,
    latitudEntrega: fila.latitud_entrega_snapshot === null ? null : Number(fila.latitud_entrega_snapshot),
    longitudEntrega: fila.longitud_entrega_snapshot === null ? null : Number(fila.longitud_entrega_snapshot),
    subtotal: Number(fila.subtotal),
    costoEntrega: Number(fila.costo_entrega),
    descuento: Number(fila.descuento),
    metodosPagoPrevistos: fila.metodos_pago_previstos as MetodoPagoPrevisto[] | null,
    observacionGeneral: fila.observacion_general,
    items: itemsDetalle,
    productosComerciales: agruparProductosPedido(itemsDetalle, grupos),
  };
}

const etiquetasEstado: Record<EstadoPedidoAdmin, string> = {
  recibido: "Recibido",
  en_revision: "En revisión",
  confirmado: "Confirmado",
  programado: "Programado",
  preparando: "Preparando",
  listo_despacho: "Listo para despacho",
  en_reparto: "En reparto",
  entregado: "Entregado",
  entrega_fallida: "Entrega fallida",
  cancelado: "Cancelado",
};

export function obtenerEtiquetaEstadoPedido(estado: EstadoPedidoAdmin) {
  return etiquetasEstado[estado];
}

export function formatearCantidadPedido(cantidad: number, unidad: string) {
  const texto = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 }).format(cantidad);
  return unidad === "KG" ? `${texto} kg` : texto;
}

export function formatearCantidadConUnidadEntrega(cantidad: number, unidad: string) {
  const texto = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 }).format(cantidad);
  return unidad === "KG" ? `${texto} kg` : `${texto} ${cantidad === 1 ? "unidad" : "unidades"}`;
}

export function formatearCantidadPreparacion(item: Pick<ItemPreparacionPedidoAdmin, "cantidad" | "nombrePresentacion" | "unidad" | "modoCantidadSnapshot">) {
  return formatearCantidadPreparacionEntrega(item.cantidad, item.nombrePresentacion, item.unidad, item.modoCantidadSnapshot);
}

export function obtenerEtiquetaCanalPedido(canal: string | null) {
  if (canal === "manual") return "Manual · Administrativo";
  if (canal === "web") return "Web";
  if (canal === "whatsapp") return "WhatsApp";
  return canal || "No registrado";
}

// Conteo acotado para el selector: sólo lecturas, sin cargar líneas ni abrir jornadas.
export async function obtenerConteoPedidosPorFecha(desde: string, hasta: string) {
  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await leerCompleto((desdeFila, hastaFila) => supabase.from("pedidos")
    .select("id,fecha_entrega").gte("fecha_entrega", desde).lte("fecha_entrega", hasta)
    .neq("estado", "cancelado").order("id").range(desdeFila, hastaFila));
  if (error) throw error;
  const conteo: Record<string, number> = {};
  for (const pedido of data ?? []) {
    if (pedido.fecha_entrega) conteo[pedido.fecha_entrega] = (conteo[pedido.fecha_entrega] ?? 0) + 1;
  }
  return conteo;
}

// Coordenadas históricas del pedido: no sustituir por otra dirección del cliente.
export async function obtenerCoordenadasRuta(ids: string[]) {
  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await leerPorIds(ids, (lote, desde, hasta) => supabase
    .from("pedidos")
    .select("id,latitud_entrega_snapshot,longitud_entrega_snapshot")
    .in("id", lote).order("id").range(desde, hasta));
  if (error) throw error;
  return new Map(data.map((fila) => [fila.id, {
    latitude: fila.latitud_entrega_snapshot == null ? null : Number(fila.latitud_entrega_snapshot),
    longitude: fila.longitud_entrega_snapshot == null ? null : Number(fila.longitud_entrega_snapshot),
  }]));
}
