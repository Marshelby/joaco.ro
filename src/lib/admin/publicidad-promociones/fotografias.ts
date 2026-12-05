import "server-only";

import { open, realpath } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

import { proyectoSupabasePromociones } from "@/lib/admin/promociones";
import { BUCKET_IMAGEN_PRODUCTO, LIMITE_IMAGEN_PRODUCTO } from "@/lib/product-image";

const raizPublica = path.join(process.cwd(), "public");
const prefijoStorage = `/storage/v1/object/public/${BUCKET_IMAGEN_PRODUCTO}/`;
const segmentoLocal = /^[\p{L}\p{M}\p{N}_ .-]+$/u;

async function leerLocal(ruta: string, limite: number, signal: AbortSignal) {
  const archivo = await open(ruta, "r");
  try {
    const datos = await archivo.stat();
    if (!datos.isFile() || datos.size > limite || datos.size === 0) return null;
    signal.throwIfAborted();
    const contenido = Buffer.alloc(datos.size);
    const { bytesRead } = await archivo.read(contenido, 0, contenido.length, 0);
    return bytesRead === contenido.length ? contenido : null;
  } finally {
    await archivo.close();
  }
}

async function leerProductoLocal(ruta: string, signal: AbortSignal) {
  const partes = ruta.slice("/products/".length).split("/").map(decodeURIComponent);
  if (partes.length > 5 || partes.some((parte) => !segmentoLocal.test(parte) || parte === "." || parte === "..")) return null;
  if (!/\.(?:webp|png|jpe?g)$/i.test(partes.at(-1) ?? "")) return null;

  const raiz = path.join(await realpath(raizPublica), "products");
  const archivo = await realpath(path.join(raiz, ...partes));
  if (!archivo.startsWith(raiz + path.sep)) return null;
  return leerLocal(archivo, 4_000_000, signal);
}

async function leerProductoStorage(ruta: string, signal: AbortSignal) {
  const url = new URL(ruta);
  if (url.origin !== proyectoSupabasePromociones || url.username || url.password || url.search || url.hash ||
      !url.pathname.startsWith(prefijoStorage)) return null;
  const clave = url.pathname.slice(prefijoStorage.length);
  if (!/^(?:[a-z0-9_-]+\/){0,3}[a-z0-9_-]+\.webp$/i.test(clave)) return null;

  const respuesta = await fetch(url, {
    redirect: "error", cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(2500)]),
  });
  if (!respuesta.body) return null;
  const lector = respuesta.body.getReader();
  try {
    if (!respuesta.ok || respuesta.headers.get("content-type")?.split(";")[0].trim() !== "image/webp" ||
        Number(respuesta.headers.get("content-length")) > LIMITE_IMAGEN_PRODUCTO) return null;
    const partes: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await lector.read();
      if (done) return Buffer.concat(partes, total);
      total += value.byteLength;
      if (total > LIMITE_IMAGEN_PRODUCTO) return null;
      partes.push(value);
    }
  } finally {
    await lector.cancel().catch(() => {});
  }
}

async function ajustarFoto(entrada: Buffer, ancho: number, alto: number, signal: AbortSignal) {
  signal.throwIfAborted();
  const imagen = sharp(entrada, { limitInputPixels: 16_000_000, pages: 1, failOn: "warning" });
  const metadatos = await imagen.metadata();
  if (!["webp", "jpeg", "png"].includes(metadatos.format ?? "")) return null;

  return imagen.autoOrient().resize(ancho, alto, { fit: "inside", withoutEnlargement: true })
    .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
}

export async function cargarFotoPublicidad(ruta: string | null | undefined, ancho: number, alto: number, signal: AbortSignal) {
  if (!ruta || ruta.length > 512) return null;
  try {
    const entrada = ruta.startsWith("/products/")
      ? await leerProductoLocal(ruta, signal)
      : await leerProductoStorage(ruta, signal);
    return entrada ? await ajustarFoto(entrada, ancho, alto, signal) : null;
  } catch {
    signal.throwIfAborted();
    return null;
  }
}

export async function cargarLogoPublicidad(tamano: number, signal: AbortSignal) {
  const entrada = await leerLocal(path.join(raizPublica, "images/logos/logo.webp"), 500_000, signal);
  const logo = entrada && await ajustarFoto(entrada, tamano, tamano, signal);
  if (!logo) throw new Error("El logo corporativo no está disponible.");
  return logo.data;
}
