import "server-only";

import sharp from "sharp";

import type { exigirSesionAdminPromociones } from "@/lib/admin/promociones";
import { dimensionesPublicidad, type IdPlantilla } from "./opciones";
import { esImagenRaster, leerImagenAcotada } from "./fotografias";

export type Caja = { x: number; y: number; w: number; h: number };

type Composicion = {
  archivo: string;
  areasProtegidas: Caja[];
  margen: number;
  margenContacto: number;
  areaUtil: Caja;
  productos: Caja;
  precios: Caja;
  contacto: Caja;
  reglas: {
    separacionX: number;
    separacionY: number;
    separacionPrecio: number;
    anchoMinimoFoto: number;
    altoMinimoFoto: number;
    ladoSuma: number;
    filasPorCantidad?: Partial<Record<number, number[][]>>;
  };
  colores: {
    tinta: string;
    acento: string;
    verdeOscuro: string;
    amarillo: string;
    crema: string;
    contacto: string;
    foto: string;
    bordeFoto: string;
    fotoPendiente: string;
  };
};

const composicionBase: Omit<Composicion, "archivo"> = {
  areasProtegidas: [
    { x: 0, y: 0, w: 1080, h: 461 },
    { x: 0, y: 1296, w: 1080, h: 37 },
  ],
  margen: 56,
  margenContacto: 22,
  areaUtil: { x: 70, y: 482, w: 940, h: 814 },
  productos: { x: 70, y: 482, w: 940, h: 628 },
  precios: { x: 192, y: 1020, w: 696, h: 260 },
  contacto: { x: 184, y: 1360, w: 712, h: 58 },
  reglas: {
    separacionX: 54, separacionY: 34, separacionPrecio: 16,
    anchoMinimoFoto: 174, altoMinimoFoto: 90, ladoSuma: 44,
  },
  colores: {
    tinta: "#103822", acento: "#126838", verdeOscuro: "#073820",
    amarillo: "#ffdf59", crema: "#f6edca", contacto: "#ffffff",
    foto: "#ffffff", bordeFoto: "#ded8bd", fotoPendiente: "#eee7ce",
  },
};

export const composiciones: Record<IdPlantilla, Composicion> = {
  superpack: { ...composicionBase, archivo: "superpack.webp" },
  superpack2: { ...composicionBase, archivo: "superpack2.webp" },
  superpack3: { ...composicionBase, archivo: "superpack3.webp" },
  superpack4: { ...composicionBase, archivo: "superpack4.webp" },
};

export class ErrorPublicidad extends Error {
  constructor(mensaje: string, readonly status = 422) {
    super(mensaje);
  }
}

function contiene(exterior: Caja, interior: Caja) {
  return interior.w > 0 && interior.h > 0 &&
    interior.x >= exterior.x && interior.y >= exterior.y &&
    interior.x + interior.w <= exterior.x + exterior.w && interior.y + interior.h <= exterior.y + exterior.h;
}

function seSuperponen(a: Caja, b: Caja) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function zonasPublicidad(id: IdPlantilla) {
  const { productos, precios, contacto, areasProtegidas, margen, margenContacto, areaUtil } = composiciones[id];
  const { ancho, alto } = dimensionesPublicidad;
  const areaSegura = { x: margen, y: margen, w: ancho - margen * 2, h: alto - margen * 2 };
  const areaSeguraContacto = { ...areaSegura, h: alto - margen - margenContacto };
  if (!contiene(areaSegura, areaUtil) || !contiene(areaSeguraContacto, contacto) ||
      !contiene(areaUtil, productos) || !contiene(areaUtil, precios) || seSuperponen(areaUtil, contacto) ||
      [areaUtil, contacto].some((caja) => areasProtegidas.some((protegida) => seSuperponen(caja, protegida)))) {
    throw new ErrorPublicidad("Las áreas de composición de la plantilla requieren ajuste.");
  }
  return { productos, precios, contacto };
}

export async function cargarPlantillaPublicidad(
  supabase: Awaited<ReturnType<typeof exigirSesionAdminPromociones>>,
  id: IdPlantilla,
  signal: AbortSignal,
) {
  const { archivo } = composiciones[id];
  const descarga = {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  } satisfies RequestInit;
  const { data, error } = await supabase.storage.from("plantillas-promociones")
    .download(archivo, {}, descarga).asStream();
  if (error) {
    signal.throwIfAborted();
    if (error.status === 404 || error.statusCode === "404" ||
        error.statusCode === "NoSuchKey" || error.statusCode === "NoSuchBucket") {
      throw new ErrorPublicidad("La plantilla aún no está disponible. Sube el archivo original desde Storage en Supabase y vuelve a intentar.", 404);
    }
    throw new ErrorPublicidad("No se pudo acceder a la plantilla privada. Revisa que el bucket esté configurado y que tu sesión siga activa.", 503);
  }

  const entrada = data && await leerImagenAcotada(data, 8 * 1024 * 1024);
  if (!entrada) throw new ErrorPublicidad("El archivo de la plantilla está vacío o supera los 8 MiB.");
  if (!esImagenRaster(entrada)) throw new ErrorPublicidad("El archivo de la plantilla debe ser WebP, PNG o JPEG.");

  try {
    const imagen = sharp(entrada, { limitInputPixels: 16_000_000, failOn: "warning" });
    const { width, height, format, pages, orientation } = await imagen.metadata();
    if (!width || !height || width * 4 !== height * 3 || (pages ?? 1) !== 1 ||
        (orientation ?? 1) !== 1 || !["webp", "png", "jpeg"].includes(format ?? "")) {
      throw new ErrorPublicidad("La plantilla debe ser una imagen WebP, PNG o JPEG estática, en orientación vertical 3:4.");
    }
    return imagen;
  } catch (error) {
    if (error instanceof ErrorPublicidad) throw error;
    throw new ErrorPublicidad("No se pudo leer la plantilla. Revisa el archivo original en Supabase Storage.");
  }
}
