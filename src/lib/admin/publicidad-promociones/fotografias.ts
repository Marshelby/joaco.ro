import "server-only";

import { open, realpath } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { proyectoSupabasePromociones } from "@/lib/admin/promociones";
import { BUCKET_IMAGEN_PRODUCTO, LIMITE_IMAGEN_PRODUCTO, PREFIJO_IMAGEN_PRODUCTO_LOCAL } from "@/lib/product-image";

const raizPublica = path.join(process.cwd(), "public");
const origenCatalogo = "https://hidroleufu.cl";
const prefijoProductos = PREFIJO_IMAGEN_PRODUCTO_LOCAL;
const prefijoStorage = `/storage/v1/object/public/${BUCKET_IMAGEN_PRODUCTO}/`;
const limiteFotoLocal = 4_000_000;

class FotoNoDisponible extends Error {}

function segmentos(ruta: string) {
  const partes = ruta.split("/").map(decodeURIComponent);
  if (partes.some((parte) => !parte || parte === "." || parte === ".." || /[/\\\p{Cc}]/u.test(parte))) return null;
  return partes;
}

export async function leerImagenAcotada(contenido: ReadableStream<Uint8Array>, limite: number) {
  const lector = contenido.getReader();
  try {
    const partes: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await lector.read();
      if (done) return total ? Buffer.concat(partes, total) : null;
      total += value.byteLength;
      if (total > limite) return null;
      partes.push(value);
    }
  } finally {
    await lector.cancel().catch(() => {});
  }
}

export function esImagenRaster(entrada: Buffer) {
  return entrada.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
    entrada.subarray(0, 3).equals(Buffer.from([255, 216, 255])) ||
    (entrada.toString("ascii", 0, 4) === "RIFF" && entrada.toString("ascii", 8, 12) === "WEBP");
}

async function leerProductoLocal(partes: string[], signal: AbortSignal) {
  const raiz = path.join(await realpath(raizPublica), prefijoProductos.slice(1, -1));
  const archivo = await realpath(path.join(raiz, ...partes));
  if (!archivo.startsWith(raiz + path.sep)) throw new FotoNoDisponible("ruta local no admitida");
  const lector = await open(archivo, "r");
  try {
    const datos = await lector.stat();
    if (!datos.isFile() || datos.size > limiteFotoLocal || datos.size === 0) {
      throw new FotoNoDisponible("archivo local vacío, inválido o demasiado grande");
    }
    signal.throwIfAborted();
    const contenido = Buffer.alloc(datos.size);
    const { bytesRead } = await lector.read(contenido, 0, contenido.length, 0);
    if (bytesRead !== contenido.length) throw new FotoNoDisponible("lectura incompleta del archivo local");
    return contenido;
  } finally {
    await lector.close();
  }
}

async function leerFotoPublica(destino: URL, limite: number, signal: AbortSignal) {
  const respuesta = await fetch(destino, {
    redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(2_500)]),
  });
  if (!respuesta.ok || !respuesta.body || Number(respuesta.headers.get("content-length")) > limite) {
    await respuesta.body?.cancel().catch(() => {});
    if (!respuesta.ok) throw new FotoNoDisponible(`origen público respondió HTTP ${respuesta.status}`);
    throw new FotoNoDisponible("archivo público vacío o demasiado grande");
  }
  const entrada = await leerImagenAcotada(respuesta.body, limite);
  if (!entrada) throw new FotoNoDisponible("archivo público vacío o demasiado grande");
  return entrada;
}

async function resolverFoto(ruta: string, signal: AbortSignal) {
  if (ruta.startsWith(prefijoProductos)) {
    const partes = segmentos(ruta.split(/[?#]/, 1)[0].slice(prefijoProductos.length));
    if (!partes) throw new FotoNoDisponible("ruta local no admitida");
    try {
      return await leerProductoLocal(partes, signal);
    } catch (error) {
      signal.throwIfAborted();
      const codigo = error instanceof Error && "code" in error ? error.code : null;
      if (codigo !== "ENOENT" && codigo !== "ENOTDIR") throw error;
    }
    // Los archivos de public/ también se sirven fuera del paquete de la función.
    if (process.env.VERCEL !== "1") throw new FotoNoDisponible("archivo local ausente");
    const destino = new URL(prefijoProductos + partes.map(encodeURIComponent).join("/"), origenCatalogo);
    return leerFotoPublica(destino, limiteFotoLocal, signal);
  }

  const url = new URL(ruta);
  if (url.origin !== proyectoSupabasePromociones || url.username || url.password || url.search || url.hash ||
      !url.pathname.startsWith(prefijoStorage)) throw new FotoNoDisponible("origen o ruta fuera del catálogo");
  const clave = segmentos(url.pathname.slice(prefijoStorage.length));
  if (!clave) throw new FotoNoDisponible("ruta de Storage no admitida");
  const destino = new URL(prefijoStorage + clave.map(encodeURIComponent).join("/"), proyectoSupabasePromociones);
  return leerFotoPublica(destino, LIMITE_IMAGEN_PRODUCTO, signal);
}

export async function cargarFotoPublicidad(ruta: string | null | undefined, ancho: number, alto: number, signal: AbortSignal) {
  if (!ruta) return { motivo: "el catálogo no tiene una fotografía asignada" };
  if (ruta.length > 2048) return { motivo: "ruta fuera del límite admitido" };
  let entrada: Buffer;
  try {
    entrada = await resolverFoto(ruta, signal);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof FotoNoDisponible) return { motivo: error.message };
    if (error instanceof URIError) return { motivo: "codificación de ruta inválida" };
    return { motivo: "no se pudo acceder al origen de la fotografía" };
  }
  if (!esImagenRaster(entrada)) return { motivo: "el contenido no es WebP, PNG ni JPEG" };

  try {
    const imagen = sharp(entrada, { limitInputPixels: 16_000_000, pages: 1, failOn: "warning" });
    const { format, hasAlpha } = await imagen.metadata();
    if (!["webp", "jpeg", "png"].includes(format ?? "")) return { motivo: "formato de imagen no admitido" };
    // Mantiene la transparencia original y los blancos del producto.
    const raster = await imagen.autoOrient().resize(ancho, alto, { fit: "inside" })
      .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
    return { imagen: raster, opaca: !hasAlpha };
  } catch {
    signal.throwIfAborted();
    return { motivo: "contenido corrupto o fuera de los límites de decodificación" };
  }
}
