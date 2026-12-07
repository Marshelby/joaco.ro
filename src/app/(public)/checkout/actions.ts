"use server";

import { promotionCheckoutEnabled } from "@/config/promotion-checkout";
import { esFechaCalendario } from "@/lib/operational-date";
import { revalidatePath } from "next/cache";

import { normalizarMetodosPagoPrevistos } from "@/lib/payment-intent";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";

export type EstadoCrearPedido = {
  error?: string;
  pedidoId?: string;
  numeroPedido?: string;
  incierto?: boolean;
  descartado?: boolean;
};

const mensajesRpc: Record<string, string> = {
  NO_AUTORIZADO: "No tienes permisos para confirmar este pedido.",
  CLIENTE_INVALIDO: "Tu cuenta de cliente no está habilitada para realizar pedidos.",
  DIRECCION_INVALIDA: "La dirección seleccionada ya no está disponible. Revisa tu pedido.",
  DIRECCION_REQUERIDA: "Selecciona una dirección de entrega para confirmar el pedido.",
  DIRECCION_SIN_UBICACION: "Completa la ubicación de esta dirección antes de confirmar el pedido.",
  DIRECCION_SIN_ZONA_VALIDA: "Selecciona una zona de entrega disponible antes de confirmar el pedido.",
  FECHA_ENTREGA_REQUERIDA: "Selecciona una fecha de entrega para confirmar el pedido.",
  FECHA_ENTREGA_INVALIDA: "La fecha de entrega seleccionada no es válida.",
  FECHA_ENTREGA_NO_DISPONIBLE: "La fecha seleccionada ya no está disponible. Elige otra fecha de entrega.",
  ITEMS_REQUERIDOS: "Tu carrito no contiene productos válidos para confirmar.",
  ITEM_INVALIDO: "Uno de los productos del carrito no es válido. Revisa tu pedido.",
  PRESENTACION_INVALIDA: "Uno de los productos del carrito ya no es válido. Revisa tu pedido.",
  PRESENTACION_NO_DISPONIBLE: "Uno de los productos de tu carrito ya no está disponible. Revisa tu pedido e inténtalo nuevamente.",
  PRESENTACION_DUPLICADA: "El carrito contiene una presentación duplicada. Revisa tu pedido.",
  CANTIDAD_INVALIDA: "Una de las cantidades del carrito ya no es válida. Revisa tu pedido.",
  CLAVE_IDEMPOTENCIA_REQUERIDA: "No fue posible preparar el intento de pedido. Intenta nuevamente.",
  CLAVE_IDEMPOTENCIA_EN_USO: "Esta clave ya está asociada a otro intento de pedido.",
  CLAVE_HISTORICA_NO_VERIFICABLE: "Este intento corresponde a un pedido anterior y su solicitud no se puede verificar. Revisa tus pedidos antes de volver a confirmar.",
  CHECKOUT_PROMOCIONAL_DESHABILITADO: "El envío de pedidos con promociones aún no está habilitado.",
  PROMOCION_VERSION_NO_ACTIVA_O_NO_PUBLICADA: "Una promoción del carrito ya no está vigente.",
  PROMOCION_COMPONENTE_NO_DISPONIBLE: "Un producto incluido en una promoción ya no está disponible.",
  PROMOCION_COMPONENTE_INCOMPATIBLE: "Cambió la presentación de un producto incluido en una promoción.",
  PROMOCION_SOLICITUD_INVALIDA: "Revisa la selección de promociones del carrito.",
  PROMOCION_VERSION_DUPLICADA: "El carrito contiene una promoción duplicada.",
  PROMOCION_UNIDADES_INVALIDAS: "Revisa la cantidad de packs seleccionada.",
  PROMOCION_CANTIDAD_EXPANDIDA_FUERA_DE_RANGO: "Reduce la cantidad de packs seleccionada.",
  PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO: "Reduce la cantidad de packs seleccionada.",
  LIMITE_LINEAS: "El pedido debe contener entre 1 y 100 líneas.",
  LIMITE_IMPORTE: "El pedido supera el importe máximo permitido.",
  LIMITE_SOLICITUD: "El pedido supera el tamaño máximo permitido.",
  METODOS_PAGO_PREVISTOS_REQUERIDOS: "Selecciona al menos una forma de pago.",
  METODOS_PAGO_PREVISTOS_INVALIDOS: "La forma de pago seleccionada no es válida. Vuelve a intentarlo.",
};

function obtenerLineas(datos: FormData, campo: string): unknown[] | null {
  const texto = String(datos.get(campo) ?? "");
  try {
    const valor: unknown = JSON.parse(texto);
    if (!Array.isArray(valor)) return null;
    return valor;
  } catch {
    return null;
  }
}

export async function crearPedidoCheckout(_: EstadoCrearPedido, datos: FormData): Promise<EstadoCrearPedido> {
  const items = obtenerLineas(datos, "items");
  const promociones = obtenerLineas(datos, "promociones");
  const usuarioId = String(datos.get("usuarioId") ?? "");
  const clienteId = String(datos.get("clienteId") ?? "");
  const claveIdempotencia = String(datos.get("claveIdempotencia") ?? "").trim();
  const direccionClienteId = String(datos.get("direccionClienteId") ?? "").trim() || null;
  const fechaEntrega = String(datos.get("fechaEntrega") ?? "").trim();
  const observacion = String(datos.get("observacion") ?? "").trim() || null;
  const metodosPagoPrevistos = normalizarMetodosPagoPrevistos(datos.getAll("metodosPagoPrevistos"));

  if (!claveIdempotencia || !clienteId) return { incierto: true, error: "No fue posible identificar el intento guardado." };

  let rechazo: string | undefined;
  if (!items || !promociones || items.length + promociones.length === 0) {
    rechazo = "No fue posible preparar el pedido. Revisa el carrito e inténtalo nuevamente.";
  } else if (!direccionClienteId) {
    rechazo = "Selecciona una dirección con ubicación marcada para confirmar el pedido.";
  } else if (!esFechaCalendario(fechaEntrega)) {
    rechazo = "Selecciona una fecha de entrega para confirmar el pedido.";
  } else if (!metodosPagoPrevistos) {
    rechazo = "Selecciona al menos una forma de pago.";
  }

  const supabase = await crearClienteSupabaseServidor();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user || sesion.user.id !== usuarioId) return {
    incierto: true, error: "Inicia sesión con tu cuenta de cliente para verificar este intento.",
  };

  const parametros = {
    p_cliente_id: clienteId,
    p_direccion_cliente_id: direccionClienteId,
    p_items: items,
    p_promociones: promociones,
    p_observacion: observacion,
    p_clave_idempotencia: claveIdempotencia,
    p_fecha_entrega: esFechaCalendario(fechaEntrega) ? fechaEntrega : null,
    p_metodos_pago_previstos: metodosPagoPrevistos,
  };
  const mensajeIncierto = "No pudimos verificar el resultado. Reintenta la misma solicitud.";
  let pedido: { pedido_id?: unknown; numero_pedido?: unknown } | null | undefined;
  if (!rechazo) {
    const rpc = promociones?.length && !promotionCheckoutEnabled
      ? "recuperar_pedido_desde_carrito" : "crear_pedido_desde_carrito";
    const { data, error } = await supabase.rpc(rpc, parametros);
    if (error) {
      const mensaje = Object.hasOwn(mensajesRpc, error.message) ? mensajesRpc[error.message] : undefined;
      if (!mensaje || error.code !== "P0001" || error.message === "CLAVE_HISTORICA_NO_VERIFICABLE") {
        return { incierto: true, error: mensaje ?? mensajeIncierto };
      }
      rechazo = mensaje;
    } else {
      pedido = Array.isArray(data) ? data[0] : data;
    }
  }

  if (rechazo) {
    const { data, error } = await supabase.rpc("resolver_intento_checkout", parametros);
    if (error) {
      const mensaje = Object.hasOwn(mensajesRpc, error.message) ? mensajesRpc[error.message] : undefined;
      return { incierto: true, error: mensaje ?? mensajeIncierto };
    }
    if (data?.descartado === true) {
      const mensaje = rechazo === mensajesRpc.CLAVE_IDEMPOTENCIA_EN_USO
        ? "El intento anterior se cerró sin crear un pedido. Revisa los datos para volver a confirmar."
        : rechazo;
      return { descartado: true, error: mensaje };
    }
    pedido = data;
  }

  if (typeof pedido?.pedido_id !== "string" || !pedido.pedido_id
    || typeof pedido.numero_pedido !== "string" || !pedido.numero_pedido) return { incierto: true, error: mensajeIncierto };

  revalidatePath("/admin");
  revalidatePath("/admin/pedidos");
  revalidatePath(`/admin/pedidos/detalle/${pedido.pedido_id}`);
  revalidatePath(`/pedido/confirmacion/${pedido.pedido_id}`);

  return { pedidoId: pedido.pedido_id, numeroPedido: pedido.numero_pedido };
}
