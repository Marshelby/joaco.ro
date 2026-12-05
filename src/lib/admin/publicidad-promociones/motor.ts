import "server-only";

import sharp from "sharp";

import { dineroPromocion, type DetallePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

import { cargarFotoPublicidad } from "./fotografias";
import { dimensionesPublicidad, type IdPlantilla } from "./opciones";
import { composiciones, ErrorPublicidad, zonasPublicidad, type Caja } from "./plantillas";
import { ajustarTexto, type OpcionesTipograficas } from "./tipografia";

type Linea = DetallePromocion["componentes"][number];
type Colores = typeof composiciones[IdPlantilla]["colores"];

const espacioX = 36;
const espacioY = 42;
const porcentaje = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 4 });

function limpiar(valor: string) {
  return valor.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();
}

export function planificarPublicidad(componentes: Linea[], plantilla: IdPlantilla, pagina: number) {
  const zonas = zonasPublicidad(plantilla);
  const area = zonas.productos;
  const longitudMaxima = Math.max(...componentes.map((linea) =>
    Math.max(limpiar(linea.nombre_producto_snapshot).length, limpiar(linea.nombre_presentacion_snapshot).length),
  ));
  // Nombres más largos requieren mayor ancho y, sobre todo, más altura para texto.
  const anchoMinimo = Math.min(area.w, Math.max(255, Math.ceil(longitudMaxima * 7.8)));
  const altoMinimo = longitudMaxima > 44 ? 245 : 220;
  const columnasMaximas = Math.floor((area.w + espacioX) / (anchoMinimo + espacioX));
  const filasMaximas = Math.floor((area.h + espacioY) / (altoMinimo + espacioY));
  const capacidad = columnasMaximas * filasMaximas;
  if (capacidad < 1) {
    throw new ErrorPublicidad("Las áreas de composición de la plantilla requieren ajuste.");
  }

  const paginas = Math.ceil(componentes.length / capacidad);
  if (pagina > paginas) throw new ErrorPublicidad("Esta página de la composición no existe.", 404);
  // Reparte los componentes sin dejar una última página innecesariamente vacía.
  const base = Math.floor(componentes.length / paginas);
  const extras = componentes.length % paginas;
  const inicio = (pagina - 1) * base + Math.min(extras, pagina - 1);
  const cantidad = base + Number(pagina <= extras);
  const columnas = Math.min(columnasMaximas, cantidad === 4 && filasMaximas >= 2 && columnasMaximas >= 2 ? 2 : cantidad);
  const filas = Math.ceil(cantidad / columnas);
  const w = Math.floor((area.w - (columnas - 1) * espacioX) / columnas);
  const h = Math.floor((area.h - (filas - 1) * espacioY) / filas);
  const cajas: Caja[] = [];
  const sumas: Caja[] = [];

  for (let fila = 0; fila < filas; fila += 1) {
    const ocupadas = Math.min(columnas, cantidad - fila * columnas);
    const inicioX = area.x + Math.floor((area.w - ocupadas * w - (ocupadas - 1) * espacioX) / 2);
    const y = area.y + fila * (h + espacioY);
    for (let columna = 0; columna < ocupadas; columna += 1) {
      const x = inicioX + columna * (w + espacioX);
      cajas.push({ x, y, w, h });
      if (columna < ocupadas - 1) sumas.push({ x: x + w, y, w: espacioX, h: h - 76 });
    }
    if (fila < filas - 1) sumas.push({ x: area.x, y: y + h, w: area.w, h: espacioY });
  }

  return { cajas, sumas, zonas, componentes: componentes.slice(inicio, inicio + cantidad), pagina, paginas };
}

function centrar(imagen: { data: Buffer; info: { width: number; height: number } }, caja: Caja): sharp.OverlayOptions {
  return {
    input: imagen.data,
    left: caja.x + Math.floor((caja.w - imagen.info.width) / 2),
    top: caja.y + Math.floor((caja.h - imagen.info.height) / 2),
  };
}

async function texto(caja: Caja, valor: string, max: number, min: number, color: string, opciones?: OpcionesTipograficas) {
  const imagen = await ajustarTexto(valor, caja.w, caja.h, max, min, color, opciones);
  if (!imagen) throw new ErrorPublicidad(`Este texto no cabe con un tamaño legible en la plantilla: «${valor}».`);
  return centrar(imagen, caja);
}

async function producto(caja: Caja, linea: Linea, ruta: string | null | undefined, colores: Colores, signal: AbortSignal) {
  const nombre = limpiar(linea.nombre_producto_snapshot);
  const presentacion = limpiar(linea.nombre_presentacion_snapshot);
  const cantidad = formatearCantidadPreparacionEntrega(
    Number(linea.cantidad), linea.nombre_presentacion_snapshot, linea.unidad_snapshot, linea.modo_cantidad_snapshot,
  );
  const grande = caja.h > 300;
  const altoNombre = grande ? 87 : 51;
  const altoPresentacion = grande ? 62 : 36;
  const altoCantidad = grande ? 33 : 27;
  const altoFoto = caja.h - altoNombre - altoPresentacion - altoCantidad - 6;
  const anchoFoto = Math.min(caja.w - 10, Math.ceil(altoFoto * 1.85));
  const foto = await cargarFotoPublicidad(ruta, anchoFoto, altoFoto, signal);
  if (!foto) return { faltante: nombre };

  let y = caja.y + altoFoto + 6;
  const nombrePintado = await texto({ ...caja, y, h: altoNombre }, nombre, grande ? 33 : 28, 24, colores.tinta, { envolver: true });
  y += altoNombre;
  const capas = [centrar(foto, { ...caja, h: altoFoto }), nombrePintado];
  if (presentacion) {
    capas.push(await texto({ ...caja, y, h: altoPresentacion }, presentacion, grande ? 25 : 23, 21, colores.secundario, { negrita: false, envolver: true }));
  }
  y += altoPresentacion;
  capas.push(await texto({ ...caja, y, h: altoCantidad }, cantidad, grande ? 29 : 25, 23, colores.acento));
  return { capas };
}

async function bloqueEconomico(caja: Caja, resumen: ResumenPrecio, colores: Colores, pagina: number, paginas: number) {
  const capas: sharp.OverlayOptions[] = [];
  const agregar = async (y: number, h: number, valor: string, max: number, min: number, color: string, tachado = false) => {
    capas.push(await texto({
      ...caja, y: caja.y + Math.round(caja.h * y), h: Math.round(caja.h * h),
    }, valor, max, min, color, { tachado }));
  };
  if (paginas > 1) {
    await agregar(0, .11, `Componentes del pack · ${pagina} de ${paginas}`, 25, 19, colores.secundario);
  }
  await agregar(.12, .13, "= PRECIO DEL PACK COMPLETO", 28, 21, colores.tinta);
  await agregar(.26, .13, `Antes ${dineroPromocion(resumen.total_original_clp)}`, 31, 23, colores.secundario, true);
  await agregar(.39, .39, dineroPromocion(resumen.total_promocional_clp), 110, 40, colores.acento);
  const descuento = Number(resumen.descuento_efectivo_porcentaje);
  const beneficios = [
    descuento > 0 && `${porcentaje.format(descuento)}% de descuento`,
    BigInt(resumen.ahorro_clp) > BigInt(0) && `Ahorras ${dineroPromocion(resumen.ahorro_clp)}`,
  ].filter(Boolean).join("   ·   ");
  if (beneficios) await agregar(.81, .16, beneficios, 30, 21, colores.tinta);
  return capas;
}

export async function componerPublicidad(
  fondo: sharp.Sharp,
  resumen: ResumenPrecio,
  plan: ReturnType<typeof planificarPublicidad>,
  fotos: Map<string, string | null>,
  plantilla: IdPlantilla,
  signal: AbortSignal,
) {
  const { colores } = composiciones[plantilla];
  const capas: sharp.OverlayOptions[] = [];
  const faltantes = new Set<string>();
  for (let i = 0; i < plan.cajas.length; i += 2) {
    signal.throwIfAborted();
    const lote = await Promise.allSettled(plan.cajas.slice(i, i + 2).map((caja, offset) => {
      const linea = plan.componentes[i + offset];
      return producto(caja, linea, fotos.get(linea.producto_id), colores, signal);
    }));
    for (const resultado of lote) {
      if (resultado.status === "rejected") throw resultado.reason;
      if (resultado.value.capas) capas.push(...resultado.value.capas);
      else if (resultado.value.faltante !== undefined) faltantes.add(resultado.value.faltante);
    }
  }
  if (faltantes.size) {
    throw new ErrorPublicidad(`No se pudo cargar la fotografía de: ${[...faltantes].join(", ")}. Revisa las fotos de estos productos en el catálogo y vuelve a intentar.`);
  }

  for (const caja of plan.sumas) capas.push(await texto(caja, "+", 45, 32, colores.acento));
  capas.push(...await bloqueEconomico(plan.zonas.precios, resumen, colores, plan.pagina, plan.paginas));
  capas.push(await texto(plan.zonas.contacto, "hidroleufu.cl   ·   +56 9 3620 8602", 30, 23, colores.contacto));

  const { ancho, alto } = dimensionesPublicidad;
  signal.throwIfAborted();
  const png = await fondo.resize(ancho, alto, { fit: "inside" }).composite(capas)
    .timeout({ seconds: 5 }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  if (png.length > 4_400_000) {
    throw new ErrorPublicidad("El PNG excede el tamaño de respuesta permitido. Revisa la plantilla y sus imágenes.");
  }
  return png;
}
