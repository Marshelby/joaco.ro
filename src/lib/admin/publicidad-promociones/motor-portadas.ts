import "server-only";

import sharp from "sharp";

import { dineroPromocion, type DetallePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";
import type { exigirSesionAdminPromociones } from "@/lib/admin/promociones";

import { cargarFotoPublicidad, leerImagenAcotada } from "./fotografias";
import { centrar, distribuirProductos, filasEquilibradas, prepararEtiquetas, texto, textoComercial } from "./motor";
import { ErrorPublicidad } from "./plantillas";
import type { PlantillaPortada } from "./portadas";

// Coordenadas en un lienzo 16:9 común, independiente del tamaño original.
const ancho = 1600;
const alto = 900;
const precio = { x: 965, y: 159, w: 320, h: 86 };
const ahorro = { x: 1320, y: 152, w: 215, h: 72 };
const productos = { x: 188, y: 310, w: 1224, h: 472 };
const columnasMaximas = 6;
const config = {
  colores: { tinta: "#103822", acento: "#126838", verdeOscuro: "#073820" },
  reglas: {
    separacionX: 34, separacionY: 14,
    anchoMinimoFoto: 145, altoMinimoFoto: 84, ladoSuma: 32,
  },
};

export async function cargarFondoPortada(
  supabase: Awaited<ReturnType<typeof exigirSesionAdminPromociones>>,
  plantilla: PlantillaPortada,
  signal: AbortSignal,
) {
  const { data, error } = await supabase.storage.from("plantillas-promociones")
    .download(`PORTADAS/${plantilla}.webp`, {}, {
      cache: "no-store", redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
    }).asStream();
  if (error || !data) throw new ErrorPublicidad("No se pudo leer la plantilla privada en PORTADAS.");
  const bytes = await leerImagenAcotada(data, 8 * 1024 * 1024);
  if (!bytes) throw new ErrorPublicidad("La plantilla está vacía o supera los 8 MiB.");
  const fondo = sharp(bytes, { limitInputPixels: 24_000_000, failOn: "warning" });
  const meta = await fondo.metadata();
  if (meta.format !== "webp" || !meta.width || !meta.height || meta.width * 9 !== meta.height * 16 ||
      (meta.pages ?? 1) !== 1 || (meta.orientation ?? 1) !== 1) {
    throw new ErrorPublicidad("La portada requiere una plantilla WebP estática de proporción 16:9.");
  }
  return { fondo, dimensiones: `${meta.width} × ${meta.height}` };
}

export async function componerPortada(
  fondo: sharp.Sharp,
  componentes: DetallePromocion["componentes"],
  resumen: ResumenPrecio,
  fotos: Map<string, string | null>,
  signal: AbortSignal,
) {
  if (!componentes.length || componentes.length > 18) {
    throw new ErrorPublicidad("La cantidad de componentes supera el espacio legible de una portada.");
  }

  const alternativas = Array.from({ length: columnasMaximas }, (_, i) =>
    filasEquilibradas(componentes.length, columnasMaximas - i));
  const configuracion = {
    ...config,
    reglas: { ...config.reglas, filasPorCantidad: { [componentes.length]: alternativas } },
  };
  const plan = await distribuirProductos(componentes.map(textoComercial), productos, configuracion,
    prepararEtiquetas(configuracion), columnasMaximas, signal);
  if (!plan) throw new ErrorPublicidad("Los componentes o sus nombres no caben con un tamaño legible.");

  const { acento, verdeOscuro } = config.colores;
  const capas = [
    await texto(precio, dineroPromocion(resumen.total_promocional_clp), 76, 42, "#ffffff", { precio: true }),
    await texto(ahorro, dineroPromocion(resumen.ahorro_clp), 58, 32, verdeOscuro, { precio: true }),
  ];
  const marco = {
    ancho: Math.min(...plan.productos.map(({ foto }) => foto.w)),
    alto: Math.min(...plan.productos.map(({ foto }) => foto.h)),
    color: acento,
    cantidad: plan.productos.length,
  };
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

  for (const caja of plan.sumas) capas.push(await texto(caja, "+", 30, 20, acento));
  signal.throwIfAborted();
  const webp = await fondo.resize(ancho, alto).composite(capas).timeout({ seconds: 5 })
    .webp({ quality: 86 }).toBuffer();
  if (webp.length > 524288) throw new ErrorPublicidad("La portada final supera los 512 KiB.");
  return webp;
}
