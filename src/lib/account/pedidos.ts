import "server-only";

import { crearCartProductInput } from "@/lib/cart-product-input";
import { isValidCartQuantity } from "@/lib/cart-quantity";
import { getStorefrontProductsByPresentationIds } from "@/lib/storefront-catalog";
import { validarPromocionesPedidoCuenta, type EntregaLineaCuenta, type PromocionCuenta } from "@/lib/account/pedido-promociones";
import { obtenerClienteActual } from "@/lib/account/identity";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import type { SnapshotVenta } from "@/lib/admin/correcciones-types";
import type { CartProductInput } from "@/types/cart";
import type { ModoCantidadSnapshot, PreparacionEstado } from "@/lib/order-preparation";
import type { MetodoPagoPrevisto } from "@/lib/payment-intent";

export type EstadoPedidoCuenta =
  | "recibido"
  | "en_revision"
  | "confirmado"
  | "programado"
  | "preparando"
  | "listo_despacho"
  | "en_reparto"
  | "entregado"
  | "entrega_fallida"
  | "cancelado";

export type PedidoCuentaListado = {
  id: string;
  numeroPedido: string;
  estado: EstadoPedidoCuenta;
  fechaCreacion: string;
  fechaEntrega: string | null;
  total: number;
  totalFinal: number | null;
  totalVentaDefinitiva: number | null;
  regimenContable: "legado" | "entrega_v1";
  preparacionEstado: PreparacionEstado | null;
  cantidadLineas: number;
  resumenProductos: ReadonlyArray<{ id: string; nombre: string; subtotal: number; rutaImagen: string | null }>;
  entregaPorItem: Record<string, EntregaLineaCuenta>;
  promociones: readonly PromocionCuenta[];
};

export type ItemPedidoCuenta = {
  id: string;
  nombreProductoSnapshot: string;
  nombrePresentacionSnapshot: string | null;
  unidadSnapshot: string;
  modoCantidadSnapshot: ModoCantidadSnapshot | null;
  rutaImagen: string | null;
  cantidad: number;
  cantidadEntregada: number | null;
  subtotal: number;
  importeDefinitivo: number | null;
};

export type HistorialEstadoPedidoCuenta = {
  id: string;
  estadoAnterior: EstadoPedidoCuenta | null;
  estadoNuevo: EstadoPedidoCuenta;
  fechaCreacion: string;
  observacion: string | null;
};

export type PedidoCuentaDetalle = PedidoCuentaListado & {
  subtotal: number;
  costoEntrega: number;
  descuento: number;
  metodosPagoPrevistos: readonly MetodoPagoPrevisto[] | null;
  direccionSnapshot: string | null;
  comunaSnapshot: string | null;
  regionSnapshot: string | null;
  referenciaDireccionSnapshot: string | null;
  destinatarioEntrega: string | null;
  telefonoContactoEntrega: string | null;
  zonaEntrega: string | null;
  latitudEntrega: number | null;
  longitudEntrega: number | null;
  observacionGeneral: string | null;
  items: readonly ItemPedidoCuenta[];
  historial: readonly HistorialEstadoPedidoCuenta[];
};

export type MotivoLineaOmitidaRepeticion = "producto_no_disponible" | "presentacion_no_disponible" | "cantidad_invalida";

export type LineaRepetiblePedido = {
  itemPedidoId: string;
  item: CartProductInput;
  cantidad: number;
};

export type LineaOmitidaRepeticion = {
  itemPedidoId: string;
  nombreProductoSnapshot: string;
  motivo: MotivoLineaOmitidaRepeticion;
};

export type LineasRepetiblesPedido = {
  lineasValidas: readonly LineaRepetiblePedido[];
  lineasOmitidas: readonly LineaOmitidaRepeticion[];
  promociones: readonly PromocionCuenta[];
};

type PedidoListadoFila = {
  id: string;
  numero_pedido: string;
  estado: EstadoPedidoCuenta;
  fecha_creacion: string;
  fecha_entrega: string | null;
  total: number | string;
  total_final: number | string | null;
  regimen_contable: PedidoCuentaListado["regimenContable"];
  total_venta_definitiva: SnapshotVenta["total"] | null;
  productos_entrega: SnapshotVenta["productos"] | null;
  correcciones_venta_entregada: Array<Pick<SnapshotVenta, "total" | "productos">> | null;
  preparacion_estado: PreparacionEstado | null;
  promociones_cuenta: PromocionCuenta[];
  items_pedido: Array<{
    id: string;
    nombre_producto_snapshot: string;
    pedido_promocion_id: string | null;
    total_linea: number | string;
    productos: { ruta_imagen: string | null } | null;
  }> | null;
};

type PedidoDetalleFila = Omit<PedidoListadoFila, "items_pedido"> & {
  subtotal: number | string;
  costo_entrega: number | string;
  descuento: number | string;
  metodos_pago_previstos: string[] | null;
  direccion_snapshot: string | null;
  comuna_snapshot: string | null;
  region_snapshot: string | null;
  referencia_direccion_snapshot: string | null;
  destinatario_entrega_snapshot: string | null;
  telefono_contacto_entrega_snapshot: string | null;
  zona_entrega_snapshot: string | null;
  latitud_entrega_snapshot: number | string | null;
  longitud_entrega_snapshot: number | string | null;
  observacion_general: string | null;
  items_pedido: Array<{
    id: string;
    nombre_producto_snapshot: string;
    nombre_presentacion_snapshot: string | null;
    unidad_snapshot: string;
    modo_cantidad_snapshot: ModoCantidadSnapshot | null;
    productos: { ruta_imagen: string | null } | null;
    cantidad: number | string;
    pedido_promocion_id: string | null;
    total_linea: number | string;
  }> | null;
  historial_estados_pedido: Array<{
    id: string;
    estado_anterior: EstadoPedidoCuenta | null;
    estado_nuevo: EstadoPedidoCuenta;
    fecha_creacion: string;
    observacion: string | null;
  }> | null;
};

type ItemRepeticionFila = {
  id: string;
  pedido_promocion_id: string | null;
  producto_id: string | null;
  presentacion_producto_id: string | null;
  nombre_producto_snapshot: string;
  cantidad: number | string;
};

function mapPedidoListado(fila: PedidoListadoFila): PedidoCuentaListado {
  const items = fila.items_pedido ?? [];
  const promociones = validarPromocionesPedidoCuenta(fila.id, fila.promociones_cuenta, items);
  const normales = items.filter((item) => item.pedido_promocion_id === null);
  const imagenesPorItem = new Map(items.map((item) => [item.id, item.productos?.ruta_imagen]));
  const correccion = fila.correcciones_venta_entregada?.[0];
  const definitivo = correccion ? correccion.total : fila.total_venta_definitiva;
  const productosEntrega = fila.estado === "entregado" ? (correccion ? correccion.productos : fila.productos_entrega) : null;
  const ids = new Set(items.map((item) => item.id));
  const entregaPorItem: Record<string, EntregaLineaCuenta> = Object.fromEntries(
    (Array.isArray(productosEntrega) ? productosEntrega : []).filter((item) => ids.has(item.item_pedido_id)).map((item) => [
      item.item_pedido_id,
      {
        cantidad: Number.isFinite(item.cantidad_entregada) && item.cantidad_entregada >= 0 ? item.cantidad_entregada : null,
        importe: Number.isSafeInteger(item.importe_definitivo) && item.importe_definitivo >= 0 ? item.importe_definitivo : null,
      },
    ]),
  );
  return {
    id: fila.id,
    numeroPedido: fila.numero_pedido,
    estado: fila.estado,
    fechaCreacion: fila.fecha_creacion,
    fechaEntrega: fila.fecha_entrega,
    total: Number(fila.total),
    totalFinal: fila.total_final === null ? null : Number(fila.total_final),
    totalVentaDefinitiva: fila.estado === "entregado" && typeof definitivo === "number" && Number.isSafeInteger(definitivo) && definitivo >= 0 ? definitivo : null,
    regimenContable: fila.regimen_contable,
    preparacionEstado: fila.preparacion_estado,
    cantidadLineas: normales.length + promociones.length,
    resumenProductos: normales.map((item) => ({
      id: item.id,
      nombre: item.nombre_producto_snapshot,
      subtotal: Number(item.total_linea),
      rutaImagen: item.productos?.ruta_imagen ?? null,
    })),
    entregaPorItem,
    promociones: promociones.map((pack) => ({
      ...pack,
      componentes: pack.componentes.map((item) => ({
        ...item,
        rutaImagen: item.rutaImagen ?? imagenesPorItem.get(item.id) ?? null,
      })),
    })),
  };
}

export async function obtenerPedidosCuenta(): Promise<readonly PedidoCuentaListado[]> {
  const cliente = await obtenerClienteActual();
  if (!cliente) return [];

  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase
    .from("pedidos")
    .select("id,numero_pedido,estado,fecha_creacion,fecha_entrega,total,total_final,preparacion_estado,regimen_contable,total_venta_definitiva:venta_definitiva_snapshot->total,productos_entrega:venta_definitiva_snapshot->productos,correcciones_venta_entregada(total:nuevos->total,productos:nuevos->productos),promociones_cuenta,items_pedido(id,nombre_producto_snapshot,pedido_promocion_id,total_linea,productos(ruta_imagen))")
    .eq("cliente_id", cliente.id)
    .order("version", { referencedTable: "correcciones_venta_entregada", ascending: false })
    .limit(1, { referencedTable: "correcciones_venta_entregada" })
    .order("fecha_creacion", { ascending: false })
    .overrideTypes<PedidoListadoFila[], { merge: false }>();

  if (error) throw new Error("No fue posible cargar tus pedidos.");
  return (data ?? []).map(mapPedidoListado);
}

export async function obtenerPedidoCuenta(id: string): Promise<PedidoCuentaDetalle | null> {
  const cliente = await obtenerClienteActual();
  if (!cliente) return null;

  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase
    .from("pedidos")
    .select("id,numero_pedido,estado,fecha_creacion,fecha_entrega,total,total_final,preparacion_estado,regimen_contable,subtotal,costo_entrega,descuento,metodos_pago_previstos,direccion_snapshot,comuna_snapshot,region_snapshot,referencia_direccion_snapshot,destinatario_entrega_snapshot,telefono_contacto_entrega_snapshot,zona_entrega_snapshot,latitud_entrega_snapshot,longitud_entrega_snapshot,observacion_general,total_venta_definitiva:venta_definitiva_snapshot->total,productos_entrega:venta_definitiva_snapshot->productos,correcciones_venta_entregada(total:nuevos->total,productos:nuevos->productos),promociones_cuenta,items_pedido(id,nombre_producto_snapshot,nombre_presentacion_snapshot,unidad_snapshot,modo_cantidad_snapshot,cantidad,pedido_promocion_id,total_linea,productos(ruta_imagen)),historial_estados_pedido(id,estado_anterior,estado_nuevo,fecha_creacion,observacion)")
    .eq("id", id)
    .eq("cliente_id", cliente.id)
    .order("version", { referencedTable: "correcciones_venta_entregada", ascending: false })
    .limit(1, { referencedTable: "correcciones_venta_entregada" })
    .maybeSingle()
    .overrideTypes<PedidoDetalleFila, { merge: false }>();

  if (error) throw new Error("No fue posible cargar el pedido.");
  if (!data) return null;

  const fila = data;
  const items = fila.items_pedido ?? [];
  const listado = mapPedidoListado(fila);
  return {
    ...listado,
    subtotal: Number(fila.subtotal),
    costoEntrega: Number(fila.costo_entrega),
    descuento: Number(fila.descuento),
    metodosPagoPrevistos: fila.metodos_pago_previstos as MetodoPagoPrevisto[] | null,
    direccionSnapshot: fila.direccion_snapshot,
    comunaSnapshot: fila.comuna_snapshot,
    regionSnapshot: fila.region_snapshot,
    referenciaDireccionSnapshot: fila.referencia_direccion_snapshot,
    destinatarioEntrega: fila.destinatario_entrega_snapshot,
    telefonoContactoEntrega: fila.telefono_contacto_entrega_snapshot,
    zonaEntrega: fila.zona_entrega_snapshot,
    latitudEntrega: fila.latitud_entrega_snapshot === null ? null : Number(fila.latitud_entrega_snapshot),
    longitudEntrega: fila.longitud_entrega_snapshot === null ? null : Number(fila.longitud_entrega_snapshot),
    observacionGeneral: fila.observacion_general,
    items: items.filter((item) => item.pedido_promocion_id === null).map((item) => ({
      id: item.id,
      nombreProductoSnapshot: item.nombre_producto_snapshot,
      nombrePresentacionSnapshot: item.nombre_presentacion_snapshot,
      unidadSnapshot: item.unidad_snapshot,
      modoCantidadSnapshot: item.modo_cantidad_snapshot,
      rutaImagen: item.productos?.ruta_imagen ?? null,
      cantidad: Number(item.cantidad),
      cantidadEntregada: listado.entregaPorItem[item.id]?.cantidad ?? null,
      subtotal: Number(item.total_linea),
      importeDefinitivo: listado.entregaPorItem[item.id]?.importe ?? null,
    })),
    historial: (fila.historial_estados_pedido ?? [])
      .map((item) => ({
        id: item.id,
        estadoAnterior: item.estado_anterior,
        estadoNuevo: item.estado_nuevo,
        fechaCreacion: item.fecha_creacion,
        observacion: item.observacion,
      }))
      .sort((first, second) => first.fechaCreacion.localeCompare(second.fechaCreacion)),
  };
}

export async function obtenerLineasRepetiblesPedido(id: string): Promise<LineasRepetiblesPedido | null> {
  const cliente = await obtenerClienteActual();
  if (!cliente) return null;

  const supabase = await crearClienteSupabaseServidor();
  const { data, error } = await supabase
    .from("pedidos")
    .select("id,promociones_cuenta,items_pedido(id,producto_id,presentacion_producto_id,nombre_producto_snapshot,cantidad,pedido_promocion_id)")
    .eq("id", id)
    .eq("cliente_id", cliente.id)
    .maybeSingle()
    .overrideTypes<{ id: string; items_pedido: ItemRepeticionFila[] | null; promociones_cuenta: PromocionCuenta[] }, { merge: false }>();

  if (error) throw new Error("No fue posible preparar el pedido para repetir.");
  if (!data) return null;

  const items = data.items_pedido ?? [];
  const promociones = validarPromocionesPedidoCuenta(data.id, data.promociones_cuenta, items);
  const itemsHistoricos = items.filter((item) => item.pedido_promocion_id === null);
  const presentacionesIds = itemsHistoricos.flatMap((item) => item.presentacion_producto_id ? [item.presentacion_producto_id] : []);
  const productosActuales = await getStorefrontProductsByPresentationIds(presentacionesIds);
  const productosPorPresentacion = new Map(
    productosActuales.flatMap((product) => product.presentationId ? [[product.presentationId, product] as const] : []),
  );

  const lineasValidas: LineaRepetiblePedido[] = [];
  const lineasOmitidas: LineaOmitidaRepeticion[] = [];

  for (const itemHistorico of itemsHistoricos) {
    if (!itemHistorico.producto_id) {
      lineasOmitidas.push({ itemPedidoId: itemHistorico.id, nombreProductoSnapshot: itemHistorico.nombre_producto_snapshot, motivo: "producto_no_disponible" });
      continue;
    }
    if (!itemHistorico.presentacion_producto_id) {
      lineasOmitidas.push({ itemPedidoId: itemHistorico.id, nombreProductoSnapshot: itemHistorico.nombre_producto_snapshot, motivo: "presentacion_no_disponible" });
      continue;
    }

    const product = productosPorPresentacion.get(itemHistorico.presentacion_producto_id);
    const cartItem = product ? crearCartProductInput(product) : null;
    if (!cartItem) {
      lineasOmitidas.push({ itemPedidoId: itemHistorico.id, nombreProductoSnapshot: itemHistorico.nombre_producto_snapshot, motivo: "presentacion_no_disponible" });
      continue;
    }

    const cantidad = Number(itemHistorico.cantidad);
    if (!isValidCartQuantity(cartItem, cantidad)) {
      lineasOmitidas.push({ itemPedidoId: itemHistorico.id, nombreProductoSnapshot: itemHistorico.nombre_producto_snapshot, motivo: "cantidad_invalida" });
      continue;
    }

    lineasValidas.push({ itemPedidoId: itemHistorico.id, item: cartItem, cantidad });
  }

  return { lineasValidas, lineasOmitidas, promociones };
}
