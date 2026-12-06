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
const ladoMaximoAnalisis = 768;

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

function quitarFondoUniforme(datos: Buffer, ancho: number, alto: number) {
  if (ancho < 24 || alto < 24) return;
  const total = ancho * alto;
  const rojo = datos[0];
  const verde = datos[1];
  const azul = datos[2];
  if (Math.min(rojo, verde, azul) < 242 ||
      Math.max(rojo, verde, azul) - Math.min(rojo, verde, azul) > 8) return;

  const coincide = (pixel: number, tolerancia: number) => {
    const offset = pixel * 4;
    return Math.abs(datos[offset] - rojo) <= tolerancia &&
      Math.abs(datos[offset + 1] - verde) <= tolerancia &&
      Math.abs(datos[offset + 2] - azul) <= tolerancia;
  };
  // Un producto que llega al perímetro o un borde de luminosidad irregular son ambiguos.
  for (let x = 0; x < ancho; x += 1) {
    if (!coincide(x, 7) || !coincide(total - ancho + x, 7)) return;
  }
  for (let y = 1; y < alto - 1; y += 1) {
    if (!coincide(y * ancho, 7) || !coincide((y + 1) * ancho - 1, 7)) return;
  }

  const visitados = new Uint8Array(total);
  const cola = new Uint32Array(total);
  let fin = 1; // El perímetro completo está conectado con la esquina superior izquierda.
  visitados[0] = 1;

  function recorrer(tolerancia: number, maximo: number) {
    function agregar(pixel: number) {
      if (!visitados[pixel] && coincide(pixel, tolerancia)) {
        visitados[pixel] = 1;
        cola[fin++] = pixel;
      }
    }
    for (let i = 0; i < fin && fin <= maximo; i += 1) {
      const pixel = cola[i];
      const x = pixel % ancho;
      if (x > 0) agregar(pixel - 1);
      if (x < ancho - 1) agregar(pixel + 1);
      if (pixel >= ancho) agregar(pixel - ancho);
      if (pixel < total - ancho) agregar(pixel + ancho);
    }
  }

  recorrer(7, total * .85);
  const fondo = fin;
  if (fondo < total * .08 || fondo > total * .85) return;
  // Si ampliar el umbral invade una franja apreciable, falta un contorno separable.
  const maximoAmpliado = fondo + Math.floor(total * .003);
  recorrer(22, maximoAmpliado);
  if (fin > maximoAmpliado) return;

  // Solo se retira el fondo estricto. Se conservan los blancos encerrados y el RGB.
  for (let i = 0; i < fondo; i += 1) datos[cola[i] * 4 + 3] = 0;
}

function medirAlfa(datos: Buffer, ancho: number, alto: number) {
  let izquierda = ancho;
  let derecha = -1;
  let arriba = alto;
  let abajo = -1;
  let transparentes = 0;
  let visibles = 0;
  let opacos = 0;
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      const alfa = datos[(y * ancho + x) * 4 + 3];
      if (alfa === 0) {
        transparentes += 1;
        continue;
      }
      if (alfa >= 224) visibles += 1;
      if (alfa === 255) opacos += 1;
      izquierda = Math.min(izquierda, x);
      derecha = Math.max(derecha, x);
      arriba = Math.min(arriba, y);
      abajo = y;
    }
  }
  return {
    region: { left: izquierda, top: arriba, width: derecha - izquierda + 1, height: abajo - arriba + 1 },
    transparentes,
    visibles,
    opacos,
  };
}

type MarcoFoto = { ancho: number; alto: number; color: string; cantidad: number; circular?: boolean };

async function enmarcarFotoCircular(imagen: sharp.Sharp, lado: number, color: string, signal: AbortSignal) {
  const centro = lado / 2;
  const radio = centro - 5;
  const { data, info } = await imagen.resize(lado, lado, { fit: "inside" })
    .toColourspace("srgb").ensureAlpha().raw().timeout({ seconds: 3 }).toBuffer({ resolveWithObject: true });
  signal.throwIfAborted();

  // Ajustar al contorno visible permite ampliar las siluetas sin cortar sus extremos.
  // En una foto opaca se conserva el rectángulo completo dentro del círculo.
  const { width, height } = info;
  let distanciaMaxima = 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!data[(y * width + x) * 4 + 3]) continue;
      const dx = Math.abs(x + .5 - width / 2) + .5;
      const dy = Math.abs(y + .5 - height / 2) + .5;
      distanciaMaxima = Math.max(distanciaMaxima, dx * dx + dy * dy);
    }
  }
  const escala = Math.min((radio - 4) / Math.sqrt(distanciaMaxima), (lado - 2) / Math.max(width, height));
  const foto = await sharp(data, { raw: { width, height, channels: 4 } })
    .resize({
      width: Math.max(1, Math.floor(width * escala)),
      height: Math.max(1, Math.floor(height * escala)),
      fit: "inside",
    }).timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
  signal.throwIfAborted();

  const svg = (contenido: string) => Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${lado}" height="${lado}">${contenido}</svg>`,
  );
  const circulo = `cx="${centro}" cy="${centro}" r="${radio}"`;
  const marco = svg(`<circle cx="${centro}" cy="${centro}" r="${radio - .8}"
    fill="none" stroke="${color}" stroke-width="1.6"/>`);
  const base = await sharp({
    create: { width: lado, height: lado, channels: 4, background: "#fff" },
  }).composite([
    {
      input: foto.data,
      left: Math.floor((lado - foto.info.width) / 2),
      top: Math.floor((lado - foto.info.height) / 2) - 1,
    },
    { input: marco },
  ]).timeout({ seconds: 3 }).png().toBuffer();

  // Aplicar la máscara después de unir foto, fondo y marco.
  const recorte = await sharp(base).ensureAlpha().composite([
    { input: svg(`<circle ${circulo} fill="white"/>`), blend: "dest-in" },
  ]).timeout({ seconds: 3 }).png().toBuffer();
  signal.throwIfAborted();

  const sombra = svg(`
    <defs><radialGradient id="sombra">
      <stop offset="0" stop-color="#103822" stop-opacity=".24"/>
      <stop offset="${radio / (radio + 2)}" stop-color="#103822" stop-opacity=".16"/>
      <stop offset="1" stop-color="#103822" stop-opacity="0"/>
    </radialGradient></defs>
    <circle cx="${centro}" cy="${centro + 2}" r="${radio + 2}" fill="url(#sombra)"/>`);
  return sharp(sombra).composite([{ input: recorte }])
    .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
}

async function enmarcarFoto(imagen: sharp.Sharp, marco: MarcoFoto, signal: AbortSignal) {
  const { ancho, alto, color, cantidad } = marco;
  const lado = Math.min(ancho, alto);
  if (marco.circular) return enmarcarFotoCircular(imagen, lado, color, signal);
  const escala = Math.min(1, lado / 300, Math.sqrt(3 / cantidad));
  const desenfoque = 1.3 + 2.5 * escala;
  const descenso = 1 + 2 * escala;
  const margen = Math.ceil(3 * desenfoque);
  const w = ancho - 2 * margen;
  const h = alto - 2 * margen - Math.ceil(descenso);
  const radio = Math.min(5 + 12 * escala, w / 2, h / 2);
  const grosor = .9 + .65 * escala;
  const interior = Math.ceil(grosor) + Math.round(1 + 2 * escala);
  const apertura = `<rect x="0" y="0" width="${w}" height="${h}" rx="${radio}" fill="white"/>`;
  const mascara = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${apertura}</svg>`);

  const foto = await imagen.resize(w - 2 * interior, h - 2 * interior, {
    fit: "contain", position: "centre", background: "#ffffff",
  }).flatten({ background: "#ffffff" }).extend({
    top: interior, right: interior, bottom: interior, left: interior, background: "#ffffff",
  }).timeout({ seconds: 3 }).png().toBuffer();
  signal.throwIfAborted();
  const recorte = await sharp(foto).ensureAlpha().composite([{ input: mascara, blend: "dest-in" }])
    .timeout({ seconds: 3 }).png().toBuffer();

  const sombra = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}">
    <defs><filter id="sombra" filterUnits="userSpaceOnUse" x="0" y="0" width="${ancho}" height="${alto}">
      <feGaussianBlur stdDeviation="${desenfoque}"/>
    </filter></defs>
    <rect x="${margen}" y="${margen + descenso}" width="${w}" height="${h}" rx="${radio}"
      fill="#111916" fill-opacity="${.13 + .06 * escala}" filter="url(#sombra)"/>
  </svg>`);
  const mitad = grosor / 2;
  const contorno = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <rect x="${mitad}" y="${mitad}" width="${w - grosor}" height="${h - grosor}" rx="${radio - mitad}"
      fill="none" stroke="${color}" stroke-width="${grosor}"/>
  </svg>`);
  signal.throwIfAborted();
  return sharp(sombra).composite([
    { input: recorte, left: margen, top: margen },
    { input: contorno, left: margen, top: margen },
  ]).timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
}

async function tratarFoto(imagen: sharp.Sharp, ancho: number, alto: number, signal: AbortSignal, marco: MarcoFoto) {
  const { data, info } = await imagen.clone().autoOrient()
    .resize(ladoMaximoAnalisis, ladoMaximoAnalisis, { fit: "inside", withoutEnlargement: true })
    .toColourspace("srgb").ensureAlpha().raw().timeout({ seconds: 3 }).toBuffer({ resolveWithObject: true });
  signal.throwIfAborted();
  if (info.channels !== 4) return null;
  const total = info.width * info.height;
  let alfa = medirAlfa(data, info.width, info.height);
  if (alfa.opacos === total) {
    quitarFondoUniforme(data, info.width, info.height);
    alfa = medirAlfa(data, info.width, info.height);
  }
  if (!alfa.transparentes || alfa.region.width <= 0 || alfa.region.height <= 0) return null;

  const area = alfa.region.width * alfa.region.height;
  const sombra = alfa.transparentes >= total * .08 && alfa.visibles >= area * .25 &&
    Math.min(ancho, alto) >= 48 && Math.min(alfa.region.width, alfa.region.height) >= 12;
  const producto = sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract(alfa.region);
  if (marco.circular || !sombra) return { imagen: await enmarcarFoto(producto, marco, signal) };

  const reserva = Math.max(4, Math.min(12, Math.round(Math.min(ancho, alto) * .04)));
  const foto = await producto.resize(ancho, alto - reserva, { fit: "inside" })
    .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });

  const { width, height } = foto.info;
  const altoCapa = height + reserva;
  const sombraSuave = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${altoCapa}">
    <defs><radialGradient id="sombra">
      <stop offset="0" stop-color="#111916" stop-opacity=".22"/>
      <stop offset=".55" stop-color="#111916" stop-opacity=".11"/>
      <stop offset="1" stop-color="#111916" stop-opacity="0"/>
    </radialGradient></defs>
    <ellipse cx="${width / 2}" cy="${height}" rx="${width * .46}" ry="${reserva}" fill="url(#sombra)"/>
  </svg>`);
  signal.throwIfAborted();
  const integrado = await sharp(sombraSuave).composite([{ input: foto.data, left: 0, top: 0 }])
    .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
  return { imagen: integrado };
}

type FotoPublicidad = { imagen: { data: Buffer; info: sharp.OutputInfo }; motivo?: never } |
  { imagen?: never; motivo: string };

export async function cargarFotoPublicidad(
  ruta: string | null | undefined, ancho: number, alto: number, signal: AbortSignal, marco?: MarcoFoto,
): Promise<FotoPublicidad> {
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
    const { format } = await imagen.metadata();
    if (!["webp", "jpeg", "png"].includes(format ?? "")) return { motivo: "formato de imagen no admitido" };
    if (marco) {
      try {
        const tratada = await tratarFoto(imagen, ancho, alto, signal, marco);
        if (tratada) return tratada;
      } catch {
        signal.throwIfAborted();
      }
      try {
        return { imagen: await enmarcarFoto(imagen.clone().autoOrient(), marco, signal) };
      } catch {
        signal.throwIfAborted();
        if (marco.circular) return { motivo: "no se pudo componer la fotografía circular" };
        // Si falla el tratamiento opcional, aún se puede componer la foto original.
      }
    }
    signal.throwIfAborted();
    const raster = await imagen.autoOrient().resize(ancho, alto, { fit: "inside" })
      .timeout({ seconds: 3 }).png().toBuffer({ resolveWithObject: true });
    return { imagen: raster };
  } catch {
    signal.throwIfAborted();
    return { motivo: "contenido corrupto o fuera de los límites de decodificación" };
  }
}
