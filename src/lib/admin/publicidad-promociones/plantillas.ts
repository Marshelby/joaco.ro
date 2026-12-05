import "server-only";

import sharp from "sharp";

import type { exigirSesionAdminPromociones } from "@/lib/admin/promociones";
import { dimensionesPublicidad, type IdPlantilla } from "./opciones";
import { esImagenRaster, leerImagenAcotada } from "./fotografias";

export type Caja = { x: number; y: number; w: number; h: number };

type Composicion = {
  archivo: string;
  cabeceraProtegida: number;
  productos: Caja;
  precios: Caja;
  contacto: Caja;
  colores: { tinta: string; secundario: string; acento: string; contacto: string };
};

export const composiciones: Record<IdPlantilla, Composicion> = {
  superpack: {
    archivo: "superpack.webp",
    cabeceraProtegida: .32,
    productos: { x: .065, y: .335, w: .87, h: .338 },
    precios: { x: .10, y: .685, w: .80, h: .214 },
    contacto: { x: .19, y: .926, w: .62, h: .035 },
    colores: { tinta: "#173b29", secundario: "#315646", acento: "#146037", contacto: "#ffffff" },
  },
};

export class ErrorPublicidad extends Error {
  constructor(mensaje: string, readonly status = 422) {
    super(mensaje);
  }
}

function cajaEnPixeles(caja: Caja): Caja {
  const { ancho, alto } = dimensionesPublicidad;
  const x = Math.round(caja.x * ancho);
  const y = Math.round(caja.y * alto);
  return {
    x, y,
    w: Math.round((caja.x + caja.w) * ancho) - x,
    h: Math.round((caja.y + caja.h) * alto) - y,
  };
}

export function zonasPublicidad(id: IdPlantilla) {
  const { productos, precios, contacto, cabeceraProtegida } = composiciones[id];
  const cajas = [productos, precios, contacto].map(cajaEnPixeles);
  const limiteSuperior = Math.ceil(cabeceraProtegida * dimensionesPublicidad.alto);
  const { ancho, alto } = dimensionesPublicidad;
  let finAnterior = limiteSuperior;

  for (const caja of cajas) {
    if (caja.w <= 0 || caja.h <= 0 || caja.x < 0 || caja.x + caja.w > ancho ||
        caja.y < finAnterior || caja.y + caja.h > alto) {
      throw new ErrorPublicidad("Las áreas de composición de la plantilla requieren ajuste.");
    }
    finAnterior = caja.y + caja.h;
  }
  return { productos: cajas[0], precios: cajas[1], contacto: cajas[2] };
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
