import { getClosedPresentationKind } from "@/lib/cart-quantity";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";
import type { ModoCantidadSnapshot } from "@/lib/order-preparation";

const formato = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });

export function orderProductQuantity(
  cantidad: number,
  presentacion: string | null,
  unidad: string,
  modoCantidad: ModoCantidadSnapshot | null,
) {
  if (modoCantidad === "presentacion_cerrada" && !getClosedPresentationKind(presentacion ?? "")) {
    return `${formato.format(cantidad)} ${cantidad === 1 ? "presentación" : "presentaciones"}`;
  }
  return formatearCantidadPreparacionEntrega(cantidad, presentacion, unidad, modoCantidad);
}

export function orderProductFormat(
  presentacion: string | null,
  unidad: string,
  modoCantidad: ModoCantidadSnapshot | null,
  contenido?: number | null,
) {
  const tipo = presentacion ? getClosedPresentationKind(presentacion) : null;
  if (modoCantidad !== "presentacion_cerrada" && (modoCantidad || !tipo)) return null;

  if (contenido != null) {
    const unidadContenido = unidad.trim().toLowerCase();
    if (unidadContenido === "kg") return `${formato.format(contenido)} kg c/u`;
    if (["und", "unidad", "unidades"].includes(unidadContenido)) {
      return `${formato.format(contenido)} ${contenido === 1 ? "unidad" : "unidades"} c/u`;
    }
  }

  const detalle = tipo ? presentacion?.replace(new RegExp(`^\\s*${tipo}\\b\\s*`, "i"), "").trim() : presentacion;
  return detalle ? `Formato: ${detalle}` : null;
}
