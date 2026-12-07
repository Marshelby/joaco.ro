import { puedeReciclarPedido } from "@/lib/admin/pedido-reciclaje";
import {
  cargarPromocionPedido, revalidarPromocionesPedido, cargarCatalogoPedido, cargarClientePedido, cargarFechasEntregaPedido,
  cargarPedidoParaAceptar, cargarPedidoParaReciclar, consultarRevisionPedidoAsistente,
} from "@/app/(admin)/admin/pedidos/nuevo/actions";
import { cargarPosibleParaPedido } from "@/app/(admin)/admin/posibles-pedidos/precarga-actions";
import type { GrupoPromocionPedido } from "@/lib/admin/pedido-promociones";
import type { ComponentProps } from "react";
import type { OrderCustomerSelection } from "./order-customer-selection";

export type OrigenPedido =
  | { tipo: "nuevo"; cliente?: string | string[]; reciclar?: string | string[] }
  | { tipo: "promocion"; id: string; versionId: string }
  | { tipo: "aceptar"; id: string }
  | { tipo: "solicitud"; id: string; version: number };

export type PrecargaPedido = {
  formulario: ComponentProps<typeof OrderCustomerSelection>;
  paso: 0 | 1 | 2 | 4;
  titulo: string;
  avisos: string[];
  reciclado?: { id: string; version: string };
};

export async function precargarPedido(origen: OrigenPedido): Promise<PrecargaPedido> {
  if (origen.tipo === "aceptar") {
    const aceptacion = await cargarPedidoParaAceptar(origen.id);
    return { formulario: { inicial: aceptacion.inicial, aceptacion }, paso: 4, titulo: `Aceptar pedido ${aceptacion.numero}`, avisos: [] };
  }
  if (origen.tipo === "solicitud") {
    const solicitud = await cargarPosibleParaPedido(origen.id, origen.version);
    return { formulario: { inicial: solicitud.inicial, solicitud }, paso: 0, titulo: "Crear pedido", avisos: [] };
  }
  if (origen.tipo === "promocion") {
    const ficha = await cargarPromocionPedido(origen.id, origen.versionId);
    if (!ficha) throw new Error("La versión elegida dejó de estar vigente. Vuelve a Promociones y selecciona una versión activa.");
    return { formulario: { inicial: null, promocionesIniciales: [{ ...ficha, id: crypto.randomUUID(), unidades: 1 }] },
      paso: 0, titulo: "Crear pedido", avisos: [] };
  }
  if (origen.reciclar !== undefined) {
    if (typeof origen.reciclar !== "string") throw new Error("El enlace de reciclaje es inválido.");
    const id = origen.reciclar;
    const revision = await consultarRevisionPedidoAsistente(id);
    const reciclado = await cargarPedidoParaReciclar(id);
    const vigente = await consultarRevisionPedidoAsistente(id);
    if (vigente.version !== revision.version || vigente.estado !== revision.estado) throw new Error("El pedido cambió durante la precarga. Reintenta.");
    return { formulario: { inicial: reciclado.inicial, reciclado }, paso: reciclado.pasoInicial,
      titulo: "Reciclar pedido", avisos: reciclado.advertencias, reciclado: { id, version: revision.version } };
  }
  if (origen.cliente !== undefined) {
    try {
      if (typeof origen.cliente !== "string") throw new Error();
      const inicial = await cargarClientePedido(origen.cliente);
      return { formulario: { inicial }, paso: 0, titulo: "Crear pedido", avisos: [] };
    } catch {
      return { formulario: { inicial: null }, paso: 0, titulo: "Crear pedido", avisos: [
        "No fue posible validar el cliente del enlace, sus ubicaciones y saldo. Busca y selecciona un cliente activo nuevamente.",
      ] };
    }
  }
  return { formulario: { inicial: null }, paso: 0, titulo: "Crear pedido", avisos: [] };
}

export async function validarOrigenPedido(origen: OrigenPedido, precarga: PrecargaPedido) {
  if (origen.tipo === "aceptar") {
    const revision = await consultarRevisionPedidoAsistente(origen.id);
    if (revision.estado !== "recibido" || revision.version !== precarga.formulario.aceptacion?.entrega.version) {
      throw new Error("El pedido recibido cambió desde que lo abriste. Revisa su estado en el detalle.");
    }
  } else if (origen.tipo === "solicitud") {
    await cargarPosibleParaPedido(origen.id, origen.version).catch(() => {
      throw new Error("La solicitud original cambió o dejó de estar disponible. Abre su versión vigente para iniciar otro borrador.");
    });
  } else if (origen.tipo === "nuevo" && origen.reciclar !== undefined) {
    if (!precarga.reciclado || !precarga.formulario.reciclado?.promociones) {
      throw new Error("Cierra este borrador de reciclaje y vuelve a abrir el pedido original para cargar todas sus referencias.");
    }
    const revision = await consultarRevisionPedidoAsistente(precarga.reciclado.id);
    if (!puedeReciclarPedido(revision.estado) || revision.version !== precarga.reciclado.version) {
      throw new Error("El pedido original cambió o dejó de estar disponible para reciclar.");
    }
  }
}

export type UbicacionBorrador = Awaited<ReturnType<typeof cargarClientePedido>>["ubicaciones"][number];

export async function validarReferenciasPedido({
  clienteId, ubicacionId, referenciaUbicacion, pedidoRecibidoId, lineas, fecha,
}: {
  clienteId?: string | null;
  ubicacionId?: string | null;
  referenciaUbicacion?: UbicacionBorrador;
  pedidoRecibidoId?: string;
  lineas: { productoId: string | null; presentacionId: string | null; precioReferencia: number; unidad?: string; cantidadPresentacion?: number }[];
  fecha?: string | null;
}) {
  const [cliente, catalogo, fechas] = await Promise.all([
    clienteId ? cargarClientePedido(clienteId, pedidoRecibidoId).catch(() => {
      throw new Error("No fue posible validar el cliente activo.");
    }) : null,
    lineas.length ? cargarCatalogoPedido(clienteId ?? undefined, ubicacionId ?? undefined, pedidoRecibidoId).catch(() => {
      throw new Error("No fue posible validar el catálogo vigente.");
    }) : null,
    fecha ? cargarFechasEntregaPedido().catch(() => {
      throw new Error("No fue posible validar las fechas disponibles.");
    }) : null,
  ]);
  if (ubicacionId) {
    const ubicacion = cliente?.ubicaciones.find((item) => item.id === ubicacionId);
    if (!ubicacion || ![ubicacion.nombre_ubicacion, ubicacion.nombre, ubicacion.direccion].some((valor) => valor?.trim())
      || ubicacion.latitud === null || !Number.isFinite(ubicacion.latitud) || Math.abs(ubicacion.latitud) > 90
      || ubicacion.longitud === null || !Number.isFinite(ubicacion.longitud) || Math.abs(ubicacion.longitud) > 180) {
      throw new Error("Selecciona una ubicación de entrega activa con nombre o dirección y coordenadas válidas.");
    }
    const campos = ["nombre_ubicacion", "nombre", "direccion", "comuna", "region", "latitud", "longitud", "zona_entrega_id"] as const;
    if (referenciaUbicacion && campos.some((campo) => referenciaUbicacion[campo] !== ubicacion[campo])) {
      throw new Error("La ubicación de entrega cambió. Vuelve a seleccionar el cliente y la ubicación para revisar sus datos.");
    }
  }
  if (catalogo && lineas.some((linea) => {
    const actual = catalogo.find((item) => item.productoId === linea.productoId && item.presentacionId === linea.presentacionId);
    return !actual || actual.precioFinalReferencia !== linea.precioReferencia
      || (linea.unidad !== undefined && actual.unidad !== linea.unidad)
      || (linea.cantidadPresentacion !== undefined && actual.cantidadPresentacion !== linea.cantidadPresentacion);
  })) throw new Error("Hay presentaciones, unidades o precios de referencia que cambiaron. Revisa los productos y precios del borrador.");
  if (fechas && !fechas.some((item) => item.fecha === fecha)) throw new Error("La fecha elegida ya no está disponible. Selecciona otra fecha de entrega.");
}

export function validarPromocionesGuardadas(grupos: GrupoPromocionPedido[]) {
  // La versión publicada conserva la composición. Enviamos solo las
  // referencias e importes para contrastarlos con la oferta y el catálogo.
  return revalidarPromocionesPedido(grupos.map(({ id, promocionId, promocionVersionId, precio, original }) =>
    ({ id, promocionId, promocionVersionId, precio, original })));
}
