"use server";

import { hasQuantityPrecision, isFractionalKgItem } from "@/lib/cart-quantity";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";
import { obtenerFechasEntregaDisponibles } from "@/lib/delivery-availability";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { administradorComercial, leerFichaComercial } from "@/lib/admin/cliente-comercial";
import { obtenerClienteAdmin, obtenerClientesAdmin } from "@/lib/admin/clientes";
import { CONFIRMACION_ADMINISTRATIVA_HABILITADA, IMPORTE_MAXIMO_PEDIDO, solicitudCabeEnRpc, totalLineaPedido, type LineaPedidoBorrador, type PedidoBorrador, type PresentacionPedido, type CrearPedidoAdministrativoParametros, type CrearPedidoAdministrativoResultado, type ConfirmarPedidoAdministrativoRespuesta } from "@/lib/admin/pedido-borrador";
import { PAYMENT_INTENT_OPTIONS, esMetodoPagoPrevisto } from "@/lib/payment-intent";
import { cotizarDespacho } from "@/lib/delivery-pricing";
import { puedeReciclarPedido } from "@/lib/admin/pedido-reciclaje";
import { ROUTES } from "@/config/routes";
import { obtenerPedidoAdmin } from "@/lib/admin/pedidos";

import { exigirSesionAdminPromociones, listarPromociones, obtenerDetallePromocion, obtenerFotosComponentesPromocion, proyectoSupabasePromociones } from "@/lib/admin/promociones";
import { fichaPromocionPedido, referenciaPromocionPedido, solicitudPromocionPedido, type FichaPromocionPedido, type ReferenciaPromocionPedido, type TarjetaPromocionPedido } from "@/lib/admin/pedido-promociones";

const importe = z.number().int().nonnegative().max(IMPORTE_MAXIMO_PEDIDO);
// Solo estructura y límites de transporte. La RPC verifica referencias,
// disponibilidad, cantidades por presentación, precios, totales y entrega.
const pedidoConfirmacion: z.ZodType<PedidoBorrador> = z.strictObject({
  clienteId: z.uuid(),
  ubicacionId: z.uuid(),
  lineas: z.array(z.strictObject({
    productoId: z.uuid(), presentacionId: z.uuid(),
    cantidad: z.number().positive().max(100000).refine(hasQuantityPrecision),
    precioReferencia: importe.positive(), totalFinal: importe,
    motivoAjuste: z.string().max(1000).nullable(), totalOriginal: importe,
  })).max(100),
  promociones: z.array(solicitudPromocionPedido).max(100).optional(),
  subtotal: importe,
  fechaEntrega: z.iso.date(),
  metodosPagoPrevistos: z.array(z.enum(PAYMENT_INTENT_OPTIONS)).min(1).max(3),
}).refine((pedido) => {
  const cantidad = pedido.lineas.length + (pedido.promociones?.length ?? 0);
  return cantidad >= 1 && cantidad <= 100;
});
const edicionPedidoRecibido = z.strictObject({
  clienteId: z.uuid().nullable(), ubicacionId: z.uuid().nullable(),
  clienteNombre: z.string().nullable(), ubicacionResumen: z.string().nullable(),
  fechaEntrega: z.iso.date().nullable(),
  metodosPagoPrevistos: z.array(z.enum(PAYMENT_INTENT_OPTIONS)).max(3),
  lineas: z.array(z.union([
    z.strictObject({ itemId: z.uuid() }),
    z.strictObject({
      itemId: z.uuid().nullable(), productoId: z.uuid().nullable(), presentacionId: z.uuid().nullable(),
      cantidad: z.number().positive().max(100000).refine(hasQuantityPrecision), precioReferencia: importe,
      totalOriginal: importe, totalFinal: importe, motivoAjuste: z.string().max(1000).nullable(),
    }),
  ])).max(100),
  promociones: z.array(solicitudPromocionPedido.extend({ grupoId: z.uuid().nullable() })).max(100).optional(),
  subtotal: importe, costoEntrega: importe, total: importe,
});
export type EdicionPedidoRecibido = z.infer<typeof edicionPedidoRecibido>;

const parametrosConfirmacion: z.ZodType<CrearPedidoAdministrativoParametros> = z.strictObject({
  p_clave_idempotencia: z.uuid(), p_pedido: pedidoConfirmacion,
});
const comprobanteConfirmacion: z.ZodType<CrearPedidoAdministrativoResultado> = z.strictObject({
  pedido_id: z.uuid(), numero_pedido: z.string().min(1), estado: z.literal("recibido"),
  subtotal: importe, costo_entrega: importe, descuento: importe, total: importe,
});

export async function confirmarPedidoAdministrativo(entrada: CrearPedidoAdministrativoParametros, identidad: string): Promise<ConfirmarPedidoAdministrativoRespuesta> {
  let db: Awaited<ReturnType<typeof administradorComercial>>;
  try {
    db = await administradorComercial();
    const { data: { user }, error } = await db.auth.getUser();
    if (error || user?.id !== identidad) {
      return { ok: false, mensaje: "Vuelve a iniciar sesión con la cuenta administradora que abrió el borrador y reintenta." };
    }
  } catch {
    return { ok: false, mensaje: "No fue posible validar tu sesión administrativa. Inicia sesión con la cuenta que abrió el borrador y reintenta." };
  }
  if (!CONFIRMACION_ADMINISTRATIVA_HABILITADA) {
    return { ok: false, mensaje: "La confirmación administrativa está deshabilitada. Tu borrador se conserva en esta página." };
  }
  const parametros = parametrosConfirmacion.safeParse(entrada);
  if (!parametros.success) return { ok: false, mensaje: "El borrador contiene datos inválidos. Revisa las etapas antes de confirmar." };
  if (!solicitudCabeEnRpc(parametros.data.p_pedido)) {
    return { ok: false, mensaje: "El pedido excede el tamaño permitido. Reduce la extensión de los motivos de ajuste." };
  }
  if (parametros.data.p_pedido.promociones?.length
    && process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/$/, "") !== proyectoSupabasePromociones) {
    return { ok: false, mensaje: "Las promociones requieren el proyecto Supabase de Hidro Leufú." };
  }
  try {
    // La RPC verifica primero el intento registrado, incluso si la promoción
    // dejó de estar activa después de una creación exitosa.
    const { data, error } = await db.rpc("crear_pedido_administrativo", parametros.data);
    if (error) {
      // Solo errores de negocio posteriores a la búsqueda idempotente prueban
      // que no hay una creación previa para esta clave. Un rechazo de sesión,
      // timeout o error de transporte no permite descartar un éxito anterior.
      const erroresSinCreacion = new Set([
        "CAMPOS_PEDIDO_INVALIDOS", "TIPOS_PEDIDO_INVALIDOS", "REFERENCIAS_PEDIDO_INVALIDAS",
        "LIMITE_LINEAS", "METODOS_PAGO_PREVISTOS_INVALIDOS", "CLIENTE_INVALIDO",
        "UBICACION_COMERCIAL_INVALIDA", "UBICACION_SIN_COORDENADAS", "NOMBRE_UBICACION_REQUERIDO",
        "ZONA_INVALIDA", "CAMPOS_LINEA_INVALIDOS", "TIPOS_LINEA_INVALIDOS",
        "REFERENCIAS_LINEA_INVALIDAS", "PRESENTACION_DUPLICADA", "CANTIDAD_O_PRECIO_INVALIDO",
        "PRODUCTO_NO_DISPONIBLE", "PRESENTACION_NO_DISPONIBLE", "CATEGORIA_NO_DISPONIBLE",
        "PRECIO_REFERENCIA_DESACTUALIZADO", "CANTIDAD_INVALIDA", "LIMITE_IMPORTE",
        "TOTAL_ORIGINAL_INCORRECTO", "MOTIVO_PRECIO_REQUERIDO", "MOTIVO_SIN_AJUSTE",
        "SUBTOTAL_INCORRECTO", "FECHA_ENTREGA_NO_DISPONIBLE",
        "PROMOCION_SOLICITUD_INVALIDA", "PROMOCION_UNIDADES_INVALIDAS",
        "PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA", "PROMOCION_VERSION_NO_PUBLICADA",
        "PROMOCION_COMPONENTE_NO_DISPONIBLE", "PROMOCION_COMPONENTE_INCOMPATIBLE",
        "PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO", "PROMOCION_CANTIDAD_EXPANDIDA_FUERA_DE_RANGO",
        "PROMOCION_PRECIO_DEBE_SER_MENOR_AL_ORIGINAL_Y_MAYOR_A_CERO", "PROMOCION_IMPORTES_NO_CONCILIADOS",
        "PROMOCION_REQUIERE_READ_COMMITTED", "SUBTOTAL_PROMOCIONAL_NO_CONCILIADO",
      ]);
      const resultadoIncierto = !erroresSinCreacion.has(error.message)
        || !["P0001", "40001"].includes(error.code);
      const mensajes: Record<string, string> = {
        NO_AUTORIZADO: "Tu sesión no tiene permisos administrativos. Vuelve a iniciar sesión.",
        CLAVE_IDEMPOTENCIA_EN_USO: "La clave de este intento está asociada a otra solicitud o cuenta. Conservamos el borrador y la clave. Revisa el pedido con la cuenta administradora que inició el intento.",
        PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA: "Una versión promocional dejó de estar vigente. En el paso 2, quita el grupo y elige una promoción activa si corresponde.",
        PROMOCION_VERSION_NO_PUBLICADA: "Una promoción dejó de estar publicada. Revisa los grupos en el paso 2.",
        PROMOCION_COMPONENTE_NO_DISPONIBLE: "Un componente promocional dejó de estar disponible. Revisa la composición y quita el grupo afectado en el paso 2.",
        PROMOCION_COMPONENTE_INCOMPATIBLE: "La presentación física de un componente cambió. Quita el grupo afectado en el paso 2 y elige una promoción compatible.",
        PROMOCION_UNIDADES_INVALIDAS: "Revisa las unidades de cada pack en el paso 2.",
        PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO: "El importe original de un pack supera el límite. Reduce sus unidades.",
        PROMOCION_CANTIDAD_EXPANDIDA_FUERA_DE_RANGO: "La cantidad física de un componente supera el límite. Reduce las unidades del pack.",
        PROMOCION_SOLICITUD_INVALIDA: "Revisa las promociones y cantidades en el paso 2.",
        PROMOCION_IMPORTES_NO_CONCILIADOS: "Los importes publicados de una promoción requieren revisión. Conservamos el borrador.",
        PROMOCION_PRECIO_DEBE_SER_MENOR_AL_ORIGINAL_Y_MAYOR_A_CERO: "Una promoción tiene un precio publicado inválido. Revisa los grupos en el paso 2.",
        SUBTOTAL_PROMOCIONAL_NO_CONCILIADO: "Los importes de las promociones no coinciden con el subtotal. Revisa el borrador.",
        PROMOCION_REQUIERE_READ_COMMITTED: "La confirmación promocional requiere revisar la configuración de la conexión. Tu borrador se conserva.",
        LIMITE_LINEAS: "El pedido admite hasta 100 líneas normales y grupos promocionales en conjunto.",
        LIMITE_IMPORTE: "El importe supera el límite admitido. Ajusta cantidades o precios.",
        PRECIO_REFERENCIA_DESACTUALIZADO: "Cambió un precio de referencia. Revisa el catálogo y los precios antes de reintentar.",
        FECHA_ENTREGA_NO_DISPONIBLE: "La fecha de entrega dejó de estar disponible. Actualiza las fechas y selecciona otra.",
        CLIENTE_INVALIDO: "El cliente ya no está disponible. Revisa la selección del cliente.",
        UBICACION_COMERCIAL_INVALIDA: "La ubicación comercial ya no está disponible para este cliente.",
        UBICACION_SIN_COORDENADAS: "La ubicación comercial requiere coordenadas válidas antes de confirmar.",
        PRODUCTO_NO_DISPONIBLE: "Un producto dejó de estar disponible. Revisa las líneas del pedido.",
        PRESENTACION_NO_DISPONIBLE: "Una presentación dejó de estar disponible. Revisa las líneas del pedido.",
        CATEGORIA_NO_DISPONIBLE: "La categoría de un producto dejó de estar disponible. Revisa las líneas del pedido.",
        ZONA_INVALIDA: "La zona de la ubicación comercial ya no está activa. Revisa la ficha del cliente.",
        NOMBRE_UBICACION_REQUERIDO: "La ubicación comercial requiere un nombre o dirección antes de confirmar.",
        CANTIDAD_INVALIDA: "Revisa las cantidades permitidas para cada presentación.",
        MOTIVO_PRECIO_REQUERIDO: "Completa el motivo de cada ajuste de total.",
        SUBTOTAL_INCORRECTO: "El subtotal no coincide con los precios vigentes de las líneas y promociones. Revisa los pasos 2 y 3 antes de confirmar.",
        TOTAL_ORIGINAL_INCORRECTO: "Un total original no coincide con el catálogo. Revisa los precios y cantidades.",
      };
      return { ok: false, resultadoIncierto, mensaje: mensajes[error.message] ?? "No fue posible confirmar el pedido. Conservamos tu borrador; reintenta sin modificarlo para recuperar el resultado del mismo intento." };
    }
    const comprobante = comprobanteConfirmacion.safeParse(data);
    const cotizacion = cotizarDespacho(parametros.data.p_pedido.subtotal);
    if (!comprobante.success || comprobante.data.subtotal !== parametros.data.p_pedido.subtotal
      || comprobante.data.costo_entrega !== cotizacion.costoEntrega || comprobante.data.descuento !== 0
      || comprobante.data.total !== cotizacion.totalEstimado) return { ok: false, mensaje: "No fue posible verificar el comprobante. El pedido podría haberse creado; reintenta sin modificar el borrador para recuperar el mismo resultado." };
    return { ok: true, pedido: comprobante.data, destino: ROUTES.adminOrder(comprobante.data.pedido_id) };
  } catch {
    return { ok: false, mensaje: "Se interrumpió la confirmación. El pedido podría haberse creado; reintenta con el mismo borrador para recuperar el resultado sin duplicarlo." };
  }
}

export async function buscarClientesPedido(busqueda: string, pagina: number) {
  await administradorComercial();
  // El rango queda limitado solo por la precisión segura de los índices numéricos.
  const limitePaginas = Math.floor(Number.MAX_SAFE_INTEGER / 50);
  return obtenerClientesAdmin(z.string().max(120).parse(busqueda), z.number().int().min(1).max(limitePaginas).parse(pagina));
}

export async function cargarClientePedido(id: string, pedidoRecibidoId?: string) {
  const clienteId = z.uuid().parse(id);
  // La ficha comprueba sesión y rol antes de consultar los datos administrativos.
  const ficha = await leerFichaComercial(clienteId);
  if (ficha.cliente.id !== clienteId || !ficha.cliente.activo) throw new Error("Cliente no disponible");
  const cuenta = await obtenerClienteAdmin(clienteId);
  if (!cuenta || !cuenta.activo) throw new Error("Cliente no disponible");
  const ubicaciones = ficha.direcciones.filter((ubicacion) => ubicacion.activa);
  if (pedidoRecibidoId) {
    const db = await administradorComercial();
    const { data: pedido, error } = await db.from("pedidos").select("id")
      .eq("id", z.uuid().parse(pedidoRecibidoId)).eq("estado", "recibido")
      .eq("canal_origen", "web").eq("cliente_id", clienteId).maybeSingle();
    if (error) throw new Error("No fue posible verificar el origen del pedido.");
    if (pedido) {
      const { data: personales, error: errorDirecciones } = await db.from("direcciones_cliente")
        .select("id,nombre_ubicacion,nombre,destinatario,telefono_contacto,direccion,comuna,region,referencia,zona_entrega_id,latitud,longitud,es_principal,activa,zonas_entrega!inner()")
        .eq("cliente_id", clienteId).eq("ambito", "personal").eq("activa", true)
        .eq("zonas_entrega.activa", true).gte("latitud", -90).lte("latitud", 90)
        .gte("longitud", -180).lte("longitud", 180)
        .order("es_principal", { ascending: false }).order("id");
      if (errorDirecciones || !personales) throw new Error("No fue posible cargar las direcciones personales del pedido.");
      ubicaciones.push(...personales);
    }
  }
  return {
    cliente: {
      id: ficha.cliente.id,
      nombre: ficha.cliente.nombre,
      telefono: ficha.cliente.telefono,
      email: ficha.cliente.email,
    },
    saldoActual: cuenta.saldoActual,
    ubicaciones,
  };
}

export async function cargarCatalogoPedido(clienteId: string | undefined, ubicacionId: string | undefined, pedidoRecibidoId?: string) {
  if (pedidoRecibidoId) {
    const db = await administradorComercial();
    const { data, error } = await db.from("pedidos").select("id")
      .eq("id", z.uuid().parse(pedidoRecibidoId)).eq("estado", "recibido").maybeSingle();
    if (error || !data) throw new Error("Pedido recibido no disponible");
    return leerCatalogoPedido();
  }
  const seleccion = await cargarClientePedido(z.uuid().parse(clienteId));
  const ubicacion = z.uuid().parse(ubicacionId);
  if (!seleccion.ubicaciones.some((item) => item.id === ubicacion)) {
    throw new Error("Ubicación no disponible");
  }
  return leerCatalogoPedido();
}

async function leerCatalogoPedido() {
  const supabase = await crearClienteSupabaseServidor();
  // Paginar presentaciones (también las de un mismo producto) evita los
  // límites implícitos de filas de Supabase y de las relaciones anidadas.
  type PresentacionCatalogo = {
    id: string; nombre: string; cantidad: number | string; unidad: string;
    precio_final: number | string; es_principal: boolean; orden: number;
    productos: { id: string; nombre: string; ruta_imagen: string | null };
  };
  const items: PresentacionCatalogo[] = [];
  let desde = 0;
  while (true) {
    const { data, error } = await supabase.from("presentaciones_producto")
      .select("id,nombre,cantidad,unidad,precio_final,es_principal,orden,productos!inner(id,nombre,ruta_imagen,activo,disponible,categorias!inner(activa))")
      .eq("activa", true).eq("productos.activo", true).eq("productos.disponible", true)
      .eq("productos.categorias.activa", true)
      .order("id").range(desde, desde + 199);
    if (error) throw new Error("No fue posible cargar el catálogo vigente");
    if (!data?.length) break;
    items.push(...(data as unknown as PresentacionCatalogo[]));
    desde += data.length;
  }
  return [...new Map(items.map((item) => [item.id, item])).values()]
    .sort((a, b) => a.productos.nombre.localeCompare(b.productos.nombre, "es-CL")
      || a.productos.id.localeCompare(b.productos.id)
      || Number(b.es_principal) - Number(a.es_principal)
      || a.orden - b.orden || a.id.localeCompare(b.id))
    .map((item) => ({
      productoId: item.productos.id, nombre: item.productos.nombre, presentacionId: item.id,
      presentacionNombre: item.nombre, cantidadPresentacion: Number(item.cantidad),
      unidad: item.unidad, precioFinalReferencia: Number(item.precio_final),
      ...(item.productos.ruta_imagen ? { rutaImagen: item.productos.ruta_imagen } : {}),
    }))
    .filter((item) => Number.isFinite(item.precioFinalReferencia) && item.precioFinalReferencia > 0
      && Number.isFinite(item.cantidadPresentacion) && item.cantidadPresentacion > 0);
}

export async function cargarFechasEntregaPedido() {
  await administradorComercial();
  return obtenerFechasEntregaDisponibles();
}

// Solo lectura: el ID de origen nunca forma parte de la confirmación del creador.
export async function cargarPedidoParaReciclar(id: string) {
  const db = await administradorComercial();
  const pedidoId = z.uuid().parse(id);
  const { data: pedido, error } = await db.from("pedidos")
    .select("cliente_id,direccion_cliente_id,estado")
    .eq("id", pedidoId).single();
  if (error || !pedido || !puedeReciclarPedido(pedido.estado)) {
    throw new Error("Solo puedes reciclar pedidos entregados o no entregados disponibles.");
  }
  const [inicial, catalogo, detalle, resultadoItems] = await Promise.all([
    cargarClientePedido(pedido.cliente_id),
    leerCatalogoPedido(),
    obtenerPedidoAdmin(pedidoId, true),
    db.from("items_pedido")
      .select("id,producto_id,presentacion_producto_id,cantidad,nombre_producto_snapshot,nombre_presentacion_snapshot,unidad_snapshot,precio_final_unitario_snapshot,total_linea")
      .eq("pedido_id", pedidoId).is("pedido_promocion_id", null).order("id").range(0, 100),
  ]);
  const { data: items, error: errorItems } = resultadoItems;
  const historicas = detalle?.productosComerciales.promociones;
  if (errorItems || !items || !detalle || !historicas || items.length !== detalle.productosComerciales.normales.length
    || items.length + historicas.length < 1 || items.length + historicas.length > 100) {
    throw new Error("No fue posible precargar el pedido completo dentro del límite de 100 líneas y grupos.");
  }

  const versiones = new Map<string, string>();
  const versionIds = [...new Set(historicas.map((grupo) => grupo.versionId))];
  if (versionIds.length) {
    const dbPromociones = await exigirSesionAdminPromociones();
    const { data, error } = await dbPromociones.from("promocion_versiones")
      .select("id,promocion_id").in("id", versionIds);
    if (error || !data || data.length !== versionIds.length) throw new Error("No fue posible recuperar todas las versiones promocionales del pedido.");
    for (const version of data) versiones.set(version.id, version.promocion_id);
  }
  const fichas = new Map<string, FichaPromocionPedido>();
  for (let inicio = 0; inicio < versionIds.length; inicio += 8) {
    await Promise.all(versionIds.slice(inicio, inicio + 8).map(async (versionId) => {
      const ficha = await leerPromocionPedido(versiones.get(versionId)!, versionId, false);
      if (!ficha) throw new Error("No fue posible recuperar la composición de una versión promocional histórica.");
      fichas.set(versionId, fichaPromocionPedido.parse({ ...ficha, rutaImagen: null }));
    }));
  }
  const promociones = historicas.map((grupo) => ({
    ...fichas.get(grupo.versionId)!, id: grupo.id, unidades: grupo.unidades,
  }));
  const importesPromocionales = Object.fromEntries(historicas.map((grupo) => [grupo.id, {
    precio: String(grupo.precioPack), subtotal: String(grupo.subtotal), unidades: grupo.unidades, numeroVersion: grupo.numeroVersion,
  }]));
  const ubicacionId = inicial.ubicaciones.find(u => u.id === pedido.direccion_cliente_id)?.id;
  const advertencias: string[] = [];
  if (!ubicacionId) advertencias.push("La dirección original ya no es una ubicación comercial activa. Selecciona una dirección vigente en el paso 1.");
  const importesNormales: Record<string, { precio: number; total: number; cantidad: number }> = {};
  const lineas: LineaPedidoBorrador[] = [];
  const ids = new Set<string>();
  for (const item of items) {
    const actual = catalogo.find(p => p.productoId === item.producto_id && p.presentacionId === item.presentacion_producto_id && !ids.has(p.presentacionId));
    // Conservar las líneas no disponibles para revisión explícita; nunca sustituir
    // por nombre ni omitir productos silenciosamente. No se copian precios antiguos.
    const presentacion = actual ?? {
      productoId: item.producto_id ?? item.id, presentacionId: item.presentacion_producto_id && !ids.has(item.presentacion_producto_id) ? item.presentacion_producto_id : item.id,
      nombre: item.nombre_producto_snapshot, presentacionNombre: item.nombre_presentacion_snapshot ?? "Presentación sin referencia vigente",
      unidad: item.unidad_snapshot, cantidadPresentacion: 0, precioFinalReferencia: 0,
    };
    const cantidad = String(item.cantidad);
    const total = actual ? totalLineaPedido(actual, cantidad, actual.precioFinalReferencia) : null;
    if (total === null) advertencias.push(`${presentacion.nombre}: revisa la presentación y cantidad en el paso 2; no tienen una selección vigente válida.`);
    ids.add(presentacion.presentacionId);
    importesNormales[presentacion.presentacionId] = {
      precio: Number(item.precio_final_unitario_snapshot), total: Number(item.total_linea), cantidad: Number(item.cantidad),
    };
    lineas.push({ presentacion, cantidad, precioReferencia: presentacion.precioFinalReferencia, totalFinal: total === null ? "" : String(total), motivoAjuste: "" });
  }
  const ubicacion = inicial.ubicaciones.find(u => u.id === ubicacionId);
  const direccionValida = ubicacion && [ubicacion.nombre_ubicacion, ubicacion.nombre, ubicacion.direccion].some(v => v?.trim())
    && ubicacion.latitud !== null && Number.isFinite(ubicacion.latitud) && Math.abs(ubicacion.latitud) <= 90
    && ubicacion.longitud !== null && Number.isFinite(ubicacion.longitud) && Math.abs(ubicacion.longitud) <= 180;
  const pasoInicial: 0 | 1 | 2 = !direccionValida ? 0 : (advertencias.length || promociones.length) ? 1 : 2;
  return { inicial, ubicacionId: ubicacionId ?? "", catalogo, lineas, advertencias, pasoInicial, promociones,
    importesNormales, importesPromocionales, fechaOriginal: detalle.fechaEntrega, totalPedidoOriginal: detalle.total };
}

export async function cargarPedidoParaAceptar(id: string) {
  const db = await administradorComercial();
  const pedidoId = z.uuid().parse(id);
  const { data: pedido, error } = await db.from("pedidos")
    .select("id,numero_pedido,estado,fecha_actualizacion,cliente_id,direccion_cliente_id,nombre_cliente_snapshot,nombre_ubicacion_snapshot,direccion_snapshot,comuna_snapshot,region_snapshot,fecha_entrega,metodos_pago_previstos,subtotal,costo_entrega,descuento,total")
    .eq("id", pedidoId).single();
  if (error || !pedido || pedido.estado !== "recibido") throw new Error("Pedido recibido no disponible.");

  const leerLineas = async () => {
    const consulta = () => db.from("items_pedido")
      .select("id,producto_id,presentacion_producto_id,cantidad,nombre_producto_snapshot,nombre_presentacion_snapshot,unidad_snapshot,precio_final_unitario_snapshot,modo_cantidad_snapshot,total_linea,productos(ruta_imagen),vinculos_items_posible_pedido(item_pedido_id),auditoria_precios_pedido_administrativo(motivo,total_original,precio_referencia)")
      .eq("pedido_id", pedidoId).is("pedido_promocion_id", null).order("id");
    const items = [];
    for (;;) {
      const { data, error } = await consulta().range(items.length, items.length + 199);
      if (error || !data) throw new Error("No fue posible leer las líneas del pedido.");
      if (!data.length) return items;
      items.push(...data);
    }
  };
  const [cliente, items, detalle] = await Promise.all([
    pedido.cliente_id ? cargarClientePedido(pedido.cliente_id, pedidoId).catch(() => null) : null,
    leerLineas(),
    obtenerPedidoAdmin(pedidoId, true),
  ]);
  const { data: vigente, error: errorVigencia } = await db.from("pedidos")
    .select("id").eq("id", pedidoId).eq("estado", "recibido")
    .eq("fecha_actualizacion", pedido.fecha_actualizacion).maybeSingle();
  if (errorVigencia || !vigente || !detalle || detalle.versionAceptacion !== pedido.fecha_actualizacion) throw new Error("El pedido cambió durante la lectura.");

  const promociones = detalle.productosComerciales.promociones.map((grupo) => ({
    ...grupo,
    subtotal: String(grupo.subtotal),
    precioPack: String(grupo.precioPack),
    ahorro: String(grupo.ahorro),
    componentes: grupo.componentes.map((item) => ({
      ...item, referencia: { ...item.referencia, totalOriginal: String(item.referencia.totalOriginal) },
    })),
  }));
  const ubicacionId = pedido.direccion_cliente_id ?? "";

  const referencias = items.map((item) => {
    const totalFinal = Number(item.total_linea);
    const cantidad = String(item.cantidad);
    const precioOriginal = Number(item.precio_final_unitario_snapshot);
    type Auditoria = { motivo: string; total_original: number | null; precio_referencia: number };
    const relacion = item.auditoria_precios_pedido_administrativo as Auditoria | Auditoria[] | null;
    const auditoria = Array.isArray(relacion) ? relacion[0] : relacion;
    const motivo = auditoria?.motivo ?? null;
    const cantidadMilesimas = BigInt(Math.round(Number(cantidad) * 1000));
    const referencia = BigInt(auditoria?.precio_referencia ?? item.precio_final_unitario_snapshot);
    const totalOriginal = Number(auditoria?.total_original ?? ((cantidadMilesimas * referencia + BigInt(500)) / BigInt(1000)));
    const fraccionable = item.modo_cantidad_snapshot
      ? item.modo_cantidad_snapshot === "kg_fraccionable"
      : item.unidad_snapshot.trim().toUpperCase() === "KG" && !/(saco|malla|caja|paquete|docena)/i.test(item.nombre_presentacion_snapshot ?? "");
    // La FK permite un solo producto, aunque el cliente sin esquema infiera un arreglo.
    const relacionProducto = item.productos;
    const producto = Array.isArray(relacionProducto) ? relacionProducto[0] : relacionProducto;
    const rutaImagen: unknown = producto?.ruta_imagen;
    const snapshot: PresentacionPedido = {
      productoId: item.producto_id ?? item.id, presentacionId: item.presentacion_producto_id ?? item.id,
      nombre: item.nombre_producto_snapshot, presentacionNombre: item.nombre_presentacion_snapshot ?? "",
      unidad: item.unidad_snapshot, cantidadPresentacion: 0,
      precioFinalReferencia: precioOriginal,
      rutaImagen: typeof rutaImagen === "string" ? rutaImagen : undefined,
    };
    const vinculo = item.vinculos_items_posible_pedido;
    const protegida = Boolean(auditoria || (Array.isArray(vinculo) ? vinculo.length : vinculo));
    return {
      editable: { presentacion: { ...snapshot, presentacionId: item.id }, cantidad, precioReferencia: precioOriginal, totalFinal: String(totalFinal), motivoAjuste: motivo ?? "" },
      original: { id: item.id, presentacion: snapshot, cantidad: Number(cantidad), totalOriginal, totalFinal, motivoAjuste: motivo,
        productoId: item.producto_id, presentacionId: item.presentacion_producto_id, protegida, fraccionable },
    };
  });

  return {
    inicial: cliente, ubicacionId, catalogo: null, lineas: referencias.map((linea) => linea.editable),
    numero: String(pedido.numero_pedido),
    entrega: {
      pedidoId, version: String(pedido.fecha_actualizacion), clienteId: pedido.cliente_id, ubicacionId: pedido.direccion_cliente_id,
      fechaEntrega: String(pedido.fecha_entrega ?? ""),
      metodosPagoPrevistos: (Array.isArray(pedido.metodos_pago_previstos) ? pedido.metodos_pago_previstos : []).filter(esMetodoPagoPrevisto),
      clienteNombre: String(pedido.nombre_cliente_snapshot),
      ubicacionResumen: [pedido.nombre_ubicacion_snapshot, pedido.direccion_snapshot, pedido.comuna_snapshot, pedido.region_snapshot].filter(Boolean).join(" · "),
      lineas: referencias.map((linea) => linea.original),
      promociones,
      subtotal: Number(pedido.subtotal), costoEntrega: Number(pedido.costo_entrega),
      descuento: Number(pedido.descuento), total: Number(pedido.total),
    },
  };
}

export async function consultarRevisionPedidoAsistente(id: string) {
  const db = await administradorComercial();
  const { data, error } = await db.from("pedidos").select("estado,fecha_actualizacion")
    .eq("id", z.uuid().parse(id)).single();
  if (error || !data) throw new Error("No fue posible verificar la versión del pedido de origen.");
  return { estado: String(data.estado), version: String(data.fecha_actualizacion) };
}

export async function confirmarPedidoRecibido(id: string, version: string, cambios: EdicionPedidoRecibido | null) {
  const pedidoId = z.uuid().safeParse(id);
  if (!pedidoId.success) return { ok: false as const, mensaje: "No fue posible identificar el pedido." };
  const destino = ROUTES.adminOrder(pedidoId.data);
  const parametros = edicionPedidoRecibido.nullable().safeParse(cambios);
  if (!parametros.success || !z.iso.datetime({ offset: true }).safeParse(version).success) {
    return { ok: false as const, mensaje: "Revisa los datos del pedido antes de confirmar." };
  }

  let db: Awaited<ReturnType<typeof administradorComercial>>;
  try {
    db = await administradorComercial();
  } catch {
    return { ok: false as const, mensaje: "No fue posible validar tu sesión administrativa. Vuelve a iniciar sesión." };
  }
  const { error } = await db.rpc("guardar_y_aceptar_pedido_recibido", {
    p_pedido_id: pedidoId.data, p_version: version, p_pedido: parametros.data,
  });
  if (error) {
    if (!error.code || ["PGRST000", "PGRST001", "PGRST002", "PGRST003", "57014"].includes(error.code)) {
      throw new Error("RESULTADO_ACEPTACION_INCIERTO");
    }
    const mensajes: Record<string, string> = {
      PGRST202: "La aceptación requiere aplicar el SQL de la Fase 10.2.",
      GRUPOS_PROMOCIONALES_INVALIDOS: "Revisa los grupos y las cantidades de packs del pedido.",
      PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA: "Para agregar o aumentar packs, la versión debe seguir activa. Revisa la selección en Productos y cantidades.",
      PROMOCION_COMPONENTE_NO_DISPONIBLE: "Un componente ya no está disponible en las condiciones de la versión. Revisa la selección de packs.",
      PROMOCION_CANTIDAD_EXPANDIDA_FUERA_DE_RANGO: "La cantidad de packs supera el rango permitido para uno de los componentes.",
      PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO: "El total original de un grupo promocional supera el máximo permitido.",
      COMPONENTE_PROMOCIONAL_PROTEGIDO: "Los componentes históricos de las promociones están protegidos.",
      REGIMEN_PROMOCIONAL_NO_COMPATIBLE: "El pedido promocional requiere el régimen entrega_v1.",
      TOTAL_PACTADO_PROMOCIONAL_INCONSISTENTE: "El subtotal del pedido promocional requiere revisión.",
      PEDIDO_MODIFICADO: "El pedido cambió desde que lo abriste. Vuelve a Pedidos y revisa su estado.",
      PEDIDO_CON_REFERENCIAS: "El pedido tiene registros vinculados que impiden editarlo desde este asistente.",
      LINEA_CON_HISTORIAL: "Una línea tiene historial vinculado y debe conservar sus valores.",
      FECHA_ENTREGA_NO_DISPONIBLE: "La fecha seleccionada dejó de estar disponible. Elige otra fecha.",
      TOTALES_INVALIDOS: "Los importes del pedido no coinciden con el resumen o están fuera del rango permitido.",
      CLIENTE_INVALIDO: "El cliente seleccionado ya no está disponible.",
      DATOS_ENTREGA_MODIFICADOS: "El nombre del cliente o la dirección cambiaron desde que los seleccionaste. Vuelve a abrir el pedido y revisa esos datos.",
      ENTREGA_INVALIDA: "Revisa los datos de entrega y los métodos previstos de pago.",
      PRECIO_REFERENCIA_DESACTUALIZADO: "Cambió el precio de un producto agregado. Actualiza el catálogo y vuelve a agregarlo.",
      LINEAS_INVALIDAS: "Revisa la disponibilidad, las cantidades y los precios de las líneas.",
      UBICACION_COMERCIAL_INVALIDA: "Revisa la ubicación seleccionada para el cliente.",
    };
    return { ok: false as const, mensaje: mensajes[error.code] ?? mensajes[error.message] ?? "No fue posible guardar el pedido editado. Verifica su estado antes de reintentar." };
  }

  revalidatePath("/admin");
  revalidatePath(ROUTES.adminOrders);
  revalidatePath("/admin/rutas");
  revalidatePath(destino);
  revalidatePath("/admin/pedidos/entregas/[fecha]", "page");
  revalidatePath("/admin/clientes");
  revalidatePath("/admin/clientes/[id]", "page");
  revalidatePath("/mi-cuenta/pedidos");
  revalidatePath(`/mi-cuenta/pedidos/${pedidoId.data}`);
  return { ok: true as const, destino };
}

export async function comprobarIdentidadBorrador(identidad: string) {
  const db = await administradorComercial();
  const { data: { user }, error } = await db.auth.getUser();
  if (error || user?.id !== identidad) throw new Error("SESION_BORRADOR_INVALIDA");
}

export async function confirmarBorradorAdmin(
  identidad: string,
  intento:
    | { tipo: "crear"; parametros: CrearPedidoAdministrativoParametros }
    | { tipo: "aceptar"; id: string; version: string; cambios: EdicionPedidoRecibido | null },
) {
  if (intento.tipo === "crear") {
    return confirmarPedidoAdministrativo(intento.parametros, z.uuid().parse(identidad));
  }
  await comprobarIdentidadBorrador(identidad);
  return confirmarPedidoRecibido(intento.id, intento.version, intento.cambios);
}

export async function cargarPromocionesPedido(): Promise<TarjetaPromocionPedido[]> {
  const { resultados } = await listarPromociones("", "activas");
  return resultados.flatMap(({ id, version, componentes }) => {
    const resumen = version?.resumen;
    if (!version || !resumen || !componentes.length) return [];
    return [{
      promocionId: id, promocionVersionId: version.id, nombre: version.nombre,
      precio: resumen.total_promocional_clp, original: resumen.total_original_clp,
      rutaImagen: componentes.find((item) => item.productos?.ruta_imagen)?.productos?.ruta_imagen ?? null,
    }];
  });
}

async function leerPromocionPedido(id: string, versionId: string, exigirActiva = true) {
  const detalle = await obtenerDetallePromocion(id, versionId);
  const version = detalle?.version;
  if (!detalle || (exigirActiva && detalle.activaId !== versionId) || version?.id !== versionId || !version.publicadaEn || !version.resumen) return null;
  return {
    promocionId: id, promocionVersionId: versionId, nombre: version.nombre,
    precio: version.resumen.total_promocional_clp, original: version.resumen.total_original_clp,
    componentes: detalle.componentes.map((item) => ({
      posicion: item.posicion, productoId: item.producto_id, presentacionId: item.presentacion_producto_id,
      nombre: item.nombre_producto_snapshot, presentacion: item.nombre_presentacion_snapshot,
      unidad: item.unidad_snapshot, modo: item.modo_cantidad_snapshot, cantidad: item.cantidad,
      cantidadPresentacion: item.cantidad_presentacion_snapshot,
    })),
  } satisfies Omit<FichaPromocionPedido, "rutaImagen">;
}

export async function cargarPromocionPedido(id: string, versionId: string): Promise<FichaPromocionPedido | null> {
  const ficha = await leerPromocionPedido(z.uuid().parse(id), z.uuid().parse(versionId));
  if (!ficha) return null;
  const fotos = await obtenerFotosComponentesPromocion(ficha.componentes.map((item) => item.productoId));
  const rutaImagen = ficha.componentes.map((item) => fotos.get(item.productoId)).find(Boolean) ?? null;
  return fichaPromocionPedido.parse({ ...ficha, rutaImagen });
}

export async function revalidarPromocionesPedido(entrada: ReferenciaPromocionPedido[]) {
  const grupos = z.array(referenciaPromocionPedido).max(100).parse(entrada);
  const db = await exigirSesionAdminPromociones();
  const versiones = [...new Map(grupos.map((grupo) => [grupo.promocionVersionId, grupo.promocionId])).entries()];
  const fichas = new Map<string, Awaited<ReturnType<typeof leerPromocionPedido>>>();
  for (let inicio = 0; inicio < versiones.length; inicio += 8) {
    const lote = await Promise.all(versiones.slice(inicio, inicio + 8).map(async ([versionId, id]) =>
      [versionId, await leerPromocionPedido(id, versionId)] as const));
    for (const [versionId, ficha] of lote) fichas.set(versionId, ficha);
  }

  type PresentacionFisica = { id: string; producto_id: string; unidad: string; cantidad: string; nombre: string };
  const ids = [...new Set([...fichas.values()].flatMap((ficha) => ficha?.componentes.map((item) => item.presentacionId) ?? []))];
  const presentaciones = new Map<string, PresentacionFisica>();
  for (let inicio = 0; inicio < ids.length; inicio += 100) {
    const { data, error } = await db.from("presentaciones_producto")
      .select("id,producto_id,unidad,cantidad:cantidad::text,nombre,productos!inner(activo,disponible,categorias!inner(activa))")
      .in("id", ids.slice(inicio, inicio + 100))
      .eq("activa", true).eq("productos.activo", true).eq("productos.disponible", true)
      .eq("productos.categorias.activa", true)
      .overrideTypes<PresentacionFisica[], { merge: false }>();
    if (error) throw new Error("No fue posible verificar los componentes promocionales.");
    for (const item of data) presentaciones.set(item.id, item);
  }

  const decimalCanonico = (cantidad: string) => cantidad.includes(".") ? cantidad.replace(/0+$/, "").replace(/\.$/, "") : cantidad;
  return grupos.flatMap((grupo) => {
    const ficha = fichas.get(grupo.promocionVersionId);
    const invalido = (mensaje: string) => [{ id: grupo.id, mensaje }];
    if (!ficha || ficha.promocionId !== grupo.promocionId) return invalido("La versión guardada dejó de estar vigente.");
    if (ficha.precio !== grupo.precio || ficha.original !== grupo.original) return invalido("Cambió el importe publicado del pack.");
    for (const item of ficha.componentes) {
      const actual = presentaciones.get(item.presentacionId);
      if (!actual || actual.producto_id !== item.productoId) return invalido("Uno de sus componentes dejó de estar disponible.");
      const fraccionable = isFractionalKgItem({ unidad: actual.unidad, cantidadPresentacion: Number(actual.cantidad), presentacionNombre: actual.nombre });
      const modo = fraccionable ? "kg_fraccionable" : /(saco|malla|caja|paquete|docena)/i.test(actual.nombre) ? "presentacion_cerrada" : "unidad";
      if (actual.unidad !== item.unidad || decimalCanonico(actual.cantidad) !== decimalCanonico(item.cantidadPresentacion)
        || modo !== item.modo) return invalido("Cambió la presentación física de uno de sus componentes.");
    }
    return [];
  });
}
