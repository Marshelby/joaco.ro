import "server-only";

import sharp from "sharp";

import { dineroPromocion, type DetallePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";
import type { exigirSesionAdminPromociones } from "@/lib/admin/promociones";

import { cargarFotoPublicidad, leerImagenAcotada } from "./fotografias";
import { centrar, distribuirProductos, texto, textoComercial } from "./motor";
import { ajustarTexto } from "./tipografia";
import { ErrorPublicidad, type Caja } from "./plantillas";
import { maxComponentesPortada, type PlantillaPortada } from "./portadas";

// Coordenadas en un lienzo 16:9 común, independiente del tamaño original.
const ancho = 1600;
const alto = 900;
const precio = { x: 960, y: 163, w: 312, h: 83 };
const ahorro = { x: 1360, y: 140, w: 168, h: 57 };
const inclinacionAhorro = -4;
// La zona común reserva ambos laterales y el pie para las decoraciones.
const productos = { x: 224, y: 306, w: 1152, h: 468 };
const columnasMaximas = 4;
const separacionX = 48;
const separacionY = 28;
const verdeCantidad = "#103322";
const transparente = { r: 0, g: 0, b: 0, alpha: 0 };

export async function cargarFondoPortada(
  supabase: Awaited<ReturnType<typeof exigirSesionAdminPromociones>>,
  plantilla: PlantillaPortada,
  signal: AbortSignal,
) {
  const descarga = {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  } satisfies RequestInit;
  let bytes: Buffer | null;
  try {
    const { data, error } = await supabase.storage.from("plantillas-promociones")
      .download(`PORTADAS/${plantilla}.webp`, {}, descarga).asStream();
    if (error?.statusCode === "NoSuchBucket") {
      throw new ErrorPublicidad("Storage no encontró el bucket privado de plantillas.", 503);
    }
    if (error?.status === 401 || error?.statusCode === "401") {
      throw new ErrorPublicidad("Storage rechazó la sesión. Vuelve a iniciar sesión.", 401);
    }
    if (error?.status === 403 || error?.statusCode === "403" || error?.statusCode === "AccessDenied") {
      throw new ErrorPublicidad("Storage denegó la lectura de la plantilla privada.", 403);
    }
    if (error?.status === 404 || error?.statusCode === "404" || error?.statusCode === "NoSuchKey") {
      throw new ErrorPublicidad(`Storage no encontró PORTADAS/${plantilla}.webp.`, 404);
    }
    if (error || !data) throw new ErrorPublicidad("No se pudo leer la plantilla desde Storage.", 503);
    bytes = await leerImagenAcotada(data, 8 * 1024 * 1024);
    descarga.signal.throwIfAborted();
  } catch (error) {
    if (descarga.signal.aborted) throw new ErrorPublicidad("La lectura de Storage excedió el tiempo disponible.", 504);
    if (error instanceof ErrorPublicidad) throw error;
    throw new ErrorPublicidad("No se pudo leer la plantilla desde Storage.", 503);
  }
  if (!bytes) throw new ErrorPublicidad("La plantilla está vacía o supera los 8 MiB.");
  const formatoInvalido = "La plantilla debe ser un WebP estático válido con orientación normal.";
  // El indicador VP8X también detecta WebP animados de un solo fotograma.
  if (bytes.length < 21 || bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WEBP" ||
      (bytes.toString("latin1", 12, 16) === "VP8X" && (bytes.readUInt8(20) & 0x02) !== 0)) {
    throw new ErrorPublicidad(formatoInvalido);
  }

  const original = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "warning" });
  const meta = await original.metadata().catch(() => {
    throw new ErrorPublicidad("Sharp no pudo leer el WebP. Revisa el archivo y el límite de 24 megapíxeles.");
  });
  if (meta.format !== "webp" || (meta.pages ?? 1) !== 1 || (meta.orientation ?? 1) !== 1) {
    throw new ErrorPublicidad(formatoInvalido);
  }
  if (!meta.width || !meta.height || meta.width * meta.height > 24_000_000) {
    throw new ErrorPublicidad("Las dimensiones de la plantilla superan el límite admitido de 24 megapíxeles.");
  }
  const diferencia = Math.abs(meta.width * alto - meta.height * ancho);
  if (diferencia * 100 > meta.height * ancho * 2) {
    throw new ErrorPublicidad("La proporción de la plantilla debe estar dentro del 2 % de 16:9.");
  }
  return { fondo: original, dimensiones: `${meta.width} × ${meta.height}` };
}

const ajusteFondo = { fit: "contain", background: transparente } satisfies sharp.ResizeOptions;

export function generarMiniaturaPortada(fondo: sharp.Sharp) {
  return fondo.resize(320, 180, ajusteFondo).timeout({ seconds: 3 }).webp().toBuffer();
}

async function componerPrecio(importe: string): Promise<sharp.OverlayOptions[]> {
  const { w, h, x, y } = precio;
  const opciones = { precio: true };
  const [frente, contorno] = await Promise.all([
    ajustarTexto(importe, w - 16, h - 16, 88, 28, "#fff3d4", opciones),
    ajustarTexto(importe, w - 16, h - 16, 88, 28, "#103322", opciones),
  ]);
  if (!frente || !contorno) throw new ErrorPublicidad("El precio no cabe en el recuadro de la portada.");

  const centro = centrar(contorno, { x: 0, y: 2, w, h });
  const baseSombra = await sharp({ create: { width: w, height: h, channels: 4, background: transparente } })
    .composite([centro]).timeout({ seconds: 2 }).png().toBuffer();
  const sombra = await sharp(baseSombra).blur(2).timeout({ seconds: 2 }).png().toBuffer();
  const borde = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([dx, dy]) =>
    centrar(contorno, { ...precio, x: x + dx, y: y + dy }));
  return [{ input: sombra, left: x, top: y }, ...borde, centrar(frente, precio)];
}

async function componerAhorro(importe: string) {
  // Reservar la expansión de la caja raster a cuatro grados antes de rotarla.
  const seno = Math.sin(Math.abs(inclinacionAhorro) * Math.PI / 180);
  const imagen = await ajustarTexto(importe, ahorro.w - Math.ceil(ahorro.h * seno) - 2,
    ahorro.h - Math.ceil(ahorro.w * seno) - 2, 48, 24, "#073820", { precio: true });
  if (!imagen) throw new ErrorPublicidad("El ahorro no cabe en la insignia de la portada.");

  const rotada = await sharp(imagen.data).rotate(inclinacionAhorro, { background: transparente })
    .timeout({ seconds: 2 }).png().toBuffer({ resolveWithObject: true });
  if (rotada.info.width > ahorro.w || rotada.info.height > ahorro.h) {
    throw new ErrorPublicidad("El ahorro rotado no cabe en la insignia de la portada.");
  }
  return centrar(rotada, ahorro);
}

async function prepararEtiquetaPortada(
  producto: ReturnType<typeof textoComercial>, caja: Caja, lado: number, unaFila: boolean,
) {
  const anchoTexto = caja.w - 12;
  // El distribuidor deja 8 px entre la foto y el texto, y 5 px entre ambas etiquetas.
  const altoTexto = caja.h - lado - 8 - 5;
  const cantidad = producto.detalle.replace(/ de$/u, "");
  const maxCantidad = unaFila ? 92 : 78;
  const maxNombre = unaFila ? 72 : 62;

  for (const max of [maxCantidad, 36]) {
    const detalle = await ajustarTexto(cantidad, anchoTexto, Math.floor(altoTexto * .53), max, 22,
      verdeCantidad, { extragruesa: true });
    if (!detalle) continue;
    const nombre = await ajustarTexto(producto.etiqueta, anchoTexto, altoTexto - detalle.info.height,
      maxNombre, 20, "#103822", { envolver: true });
    if (nombre) return [[detalle], [nombre]];
  }
  return null;
}

async function componerRestantes(restantes: number, caja: Caja): Promise<sharp.OverlayOptions[]> {
  const { w, h, x, y } = caja;
  const fondo = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <linearGradient id="oro" x2="0%" y2="100%">
        <stop stop-color="#ffe397"/>
        <stop offset=".48" stop-color="#f6c654"/>
        <stop offset="1" stop-color="#d99828"/>
      </linearGradient>
    </defs>
    <rect x="3" y="6" width="${w - 6}" height="${h - 7}" rx="27" fill="#986424" opacity=".27"/>
    <rect x="3" y="2" width="${w - 6}" height="${h - 8}" rx="27" fill="url(#oro)" stroke="#9a620e" stroke-width="2"/>
    <rect x="7" y="6" width="${w - 14}" height="${h - 16}" rx="23" fill="none" stroke="#fff0ba"/>
  </svg>`);
  return [
    { input: fondo, left: x, top: y },
    await texto({ x: x + 16, y: y + 5, w: w - 32, h: h - 14 }, `Y ${restantes} más`, 49, 24,
      verdeCantidad, { extragruesa: true }),
  ];
}

export async function componerPortada(
  fondo: sharp.Sharp,
  componentes: DetallePromocion["componentes"],
  resumen: ResumenPrecio,
  fotos: Map<string, string | null>,
  signal: AbortSignal,
) {
  const visibles = componentes.slice(0, maxComponentesPortada);
  const cantidad = visibles.length;
  if (!cantidad) throw new ErrorPublicidad("La portada requiere al menos un componente.");
  const restantes = componentes.length - cantidad;

  const filas = Array.from({ length: Math.ceil(cantidad / columnasMaximas) }, (_, i) =>
    Math.min(columnasMaximas, cantidad - i * columnasMaximas));
  const columnas = filas[0];
  const anchoComposicion = Math.min(productos.w, columnas * 350 + (columnas - 1) * separacionX);
  const anchoCelda = Math.floor((anchoComposicion - (columnas - 1) * separacionX) / columnas);
  const altoFila = Math.floor((productos.h - (filas.length - 1) * separacionY) / filas.length);
  const unaFila = filas.length === 1;
  const lado = Math.min(318, anchoCelda - 12, altoFila - (unaFila ? 150 : 115));
  const altoComposicion = unaFila ? lado + 150 : productos.h;
  const zona = {
    x: productos.x + Math.floor((productos.w - anchoComposicion) / 2),
    w: anchoComposicion,
    y: productos.y + Math.floor((productos.h - altoComposicion) / 2),
    h: altoComposicion,
  };
  const configuracion = {
    colores: { tinta: "#103822", acento: "#126838" },
    ladoFotoCircular: lado,
    reglas: {
      separacionX, separacionY,
      anchoMinimoFoto: lado, altoMinimoFoto: lado, ladoSuma: 42,
      filasPorCantidad: { [cantidad]: [filas] },
    },
  };
  const plan = await distribuirProductos(visibles.map(textoComercial), zona, configuracion,
    (producto, caja) => prepararEtiquetaPortada(producto, caja, lado, unaFila), columnasMaximas, signal);
  if (!plan) throw new ErrorPublicidad("Los componentes o sus nombres no caben con un tamaño legible.");

  const capas = [
    ...await componerPrecio(dineroPromocion(resumen.total_promocional_clp)),
    await componerAhorro(dineroPromocion(resumen.ahorro_clp)),
  ];
  const marco = { ancho: lado, alto: lado, color: "#287447", cantidad, circular: true };
  const faltantes = new Set<string>();
  for (let i = 0; i < plan.productos.length; i += 4) {
    signal.throwIfAborted();
    const lote = await Promise.all(plan.productos.slice(i, i + 4).map(async (producto) => {
      const { imagen, motivo } = await cargarFotoPublicidad(
        fotos.get(producto.id), producto.foto.w, producto.foto.h, signal, marco,
      );
      if (!imagen) {
        faltantes.add(`${producto.nombre} (${motivo})`);
        return [];
      }
      return [centrar(imagen, producto.foto), ...producto.textos];
    }));
    capas.push(...lote.flat());
  }
  if (faltantes.size) throw new ErrorPublicidad(`Fotografías pendientes: ${[...faltantes].join(", ")}.`);

  for (const caja of plan.sumas) capas.push(await texto(caja, "+", 44, 30, configuracion.colores.acento));
  // Un signo centrado en el espacio entre filas enlaza los grupos consecutivos.
  for (let fila = 1; fila < filas.length; fila += 1) {
    const inicioFila = plan.productos[fila * columnasMaximas].foto.y;
    const caja = { x: ancho / 2 - 21, y: inicioFila - separacionY, w: 42, h: separacionY };
    capas.push(await texto(caja, "+", 34, 24, configuracion.colores.acento));
  }
  if (restantes > 0) {
    // Con seis fotos, la columna exterior derecha de la segunda fila queda libre.
    const ultimaFoto = plan.productos[cantidad - 1].foto;
    const bordeDerechoFila = ultimaFoto.x + Math.ceil((ultimaFoto.w + anchoCelda) / 2);
    const x = bordeDerechoFila + Math.floor(separacionX / 2);
    const distintivo = { x, y: ultimaFoto.y + Math.floor((altoFila - 64) / 2), w: productos.x + productos.w - x, h: 64 };
    capas.push(...await componerRestantes(restantes, distintivo));
  }
  signal.throwIfAborted();
  const webp = await fondo.resize(ancho, alto, ajusteFondo).composite(capas).timeout({ seconds: 5 })
    .webp({ quality: 86 }).toBuffer();
  if (webp.length > 524288) throw new ErrorPublicidad("La portada final supera los 512 KiB.");
  return webp;
}
