import "server-only";

import { open, realpath } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { proyectoSupabasePromociones } from "@/lib/admin/promociones";
import { BUCKET_IMAGEN_PRODUCTO, LIMITE_IMAGEN_PRODUCTO } from "@/lib/product-image";

const raizPublica = path.join(process.cwd(), "public");
const prefijoProductos = "/products/";
const prefijoStorage = `/storage/v1/object/public/${BUCKET_IMAGEN_PRODUCTO}/`;
const limiteFotoLocal = 4_000_000;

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

async function leerProductoLocal(ruta: string, signal: AbortSignal) {
  const local = new URL(ruta, proyectoSupabasePromociones);
  if (local.origin !== proyectoSupabasePromociones || !local.pathname.startsWith(prefijoProductos)) return null;
  const partes = segmentos(local.pathname.slice(prefijoProductos.length));
  if (!partes || !/\.(?:webp|png|jpe?g)$/i.test(partes.at(-1) ?? "")) return null;

  const raiz = path.join(await realpath(raizPublica), "products");
  const archivo = await realpath(path.join(raiz, ...partes));
  if (!archivo.startsWith(raiz + path.sep)) return null;
  const lector = await open(archivo, "r");
  try {
    const datos = await lector.stat();
    if (!datos.isFile() || datos.size > limiteFotoLocal || datos.size === 0) return null;
    signal.throwIfAborted();
    const contenido = Buffer.alloc(datos.size);
    const { bytesRead } = await lector.read(contenido, 0, contenido.length, 0);
    return bytesRead === contenido.length ? contenido : null;
  } finally {
    await lector.close();
  }
}

async function leerProductoStorage(ruta: string, signal: AbortSignal) {
  const url = new URL(ruta);
  if (url.origin !== proyectoSupabasePromociones || url.username || url.password || url.search || url.hash ||
      !url.pathname.startsWith(prefijoStorage)) return null;
  const clave = segmentos(url.pathname.slice(prefijoStorage.length));
  if (!clave) return null;
  const destino = new URL(prefijoStorage + clave.map(encodeURIComponent).join("/"), proyectoSupabasePromociones);
  const respuesta = await fetch(destino, {
    redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(2_500)]),
  });
  if (!respuesta.body) return null;
  if (!respuesta.ok || Number(respuesta.headers.get("content-length")) > LIMITE_IMAGEN_PRODUCTO) {
    await respuesta.body.cancel().catch(() => {});
    return null;
  }
  return leerImagenAcotada(respuesta.body, LIMITE_IMAGEN_PRODUCTO);
}

export async function cargarFotoPublicidad(ruta: string | null | undefined, ancho: number, alto: number, signal: AbortSignal) {
  if (!ruta || ruta.length > 1024) return null;
  try {
    const entrada = ruta.startsWith(prefijoProductos)
      ? await leerProductoLocal(ruta, signal)
      : await leerProductoStorage(ruta, signal);
    if (!entrada || !esImagenRaster(entrada)) return null;
    signal.throwIfAborted();

    const imagen = sharp(entrada, { limitInputPixels: 16_000_000, pages: 1, failOn: "warning" });
    const { format } = await imagen.metadata();
    if (!["webp", "jpeg", "png"].includes(format ?? "")) return null;
    // Mantiene la transparencia original y los blancos del producto.
    return await imagen.autoOrient().resize(ancho, alto, { fit: "inside", withoutEnlargement: true })
      .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
  } catch {
    signal.throwIfAborted();
    return null;
  }
}
