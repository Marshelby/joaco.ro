import type { ModoCantidadSnapshot } from "@/lib/order-preparation";

export type Modalidad = "porcentaje" | "precio_final";
export type LineaPromocion = { presentacion_id: string; cantidad: string };
export type DatosPromocion = {
  nombre: string;
  descripcion: string;
  modalidad: Modalidad;
  valor: string;
  activar: boolean;
  componentes: LineaPromocion[];
};

export type ResumenPrecio = {
  total_original_clp: string;
  total_promocional_clp: string;
  ahorro_clp: string;
  descuento_efectivo_porcentaje: string;
};

export type ComponentePromocion = {
  posicion: number;
  presentacion_producto_id: string;
  nombre_producto_snapshot: string;
  nombre_presentacion_snapshot: string;
  unidad_snapshot: string;
  modo_cantidad_snapshot: ModoCantidadSnapshot;
  cantidad: string;
  precio_final_unitario_original_clp: string;
  total_original_clp: string;
  total_promocional_clp: string | null;
};

export type VistaPrevia = {
  cotizacion: ResumenPrecio & { componentes: ComponentePromocion[] };
  firma: string;
  solicitud: string;
};

export type DestinoEdicion = { id: string; revision: string; activa: boolean };
export type DetallePromocion = {
  id: string;
  revision: string;
  activaId: string | null;
  version: {
    id: string;
    numero: number;
    nombre: string;
    descripcion: string | null;
    modalidad: Modalidad;
    valor: string;
    publicadaEn: string | null;
    resumen: ResumenPrecio | null;
  } | null;
  componentes: ComponentePromocion[];
  historial: {
    id: string;
    numero: number;
    nombre: string;
    publicadaEn: string | null;
    creadaEn: string;
    precio: string | null;
  }[];
};

export type PresentacionCatalogo = {
  id: string;
  producto_id: string;
  producto: string;
  ruta_imagen: string | null;
  nombre: string;
  unidad: string;
  cantidad: string;
  precio_final: string;
  fraccionable: boolean;
  cerrada: boolean;
};

export const uuidPromocion = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const campoPromocion = "min-h-11 w-full min-w-0 rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50";

const moneda = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" });

export function dineroPromocion(valor: string | null) {
  return valor === null ? "—" : moneda.format(BigInt(valor));
}

export function importesPromocion(resumen: ResumenPrecio | null) {
  return [
    { etiqueta: "Subtotal original", valor: dineroPromocion(resumen?.total_original_clp ?? null) },
    { etiqueta: "Precio promocional", valor: dineroPromocion(resumen?.total_promocional_clp ?? null), destacado: true },
    { etiqueta: "Ahorro (CLP)", valor: dineroPromocion(resumen?.ahorro_clp ?? null) },
    { etiqueta: "Descuento efectivo", valor: resumen ? `${resumen.descuento_efectivo_porcentaje.replace(/(\.\d*?[1-9])0+$|\.0+$/, "$1").replace(".", ",")}%` : "—" },
  ];
}
