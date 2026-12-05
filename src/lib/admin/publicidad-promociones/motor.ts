import "server-only";

import sharp from "sharp";

import { dineroPromocion, type DetallePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

import { cargarFotoPublicidad, cargarLogoPublicidad } from "./fotografias";
import { formatosPublicidad, type OpcionesPublicidad } from "./opciones";

const estilos = {
  premium: {
    fondo: "#fbf8f0", alterno: "#f1ebdc", tinta: "#17382a", suave: "#466153", acento: "#20704b",
    tarjeta: "#ffffff", foto: "#f4f0e8", borde: "#ddd7c8", precio: "#e6eee4", radio: 18, titulo: "serif",
  },
  comercial: {
    fondo: "#12472f", alterno: "#1c5a3b", tinta: "#ffffff", suave: "#e8f4e9", acento: "#e3fcab",
    tarjeta: "#ffffff", foto: "#f0f7ec", borde: "#d2e6cc", precio: "#286646", radio: 30, titulo: "sans-serif",
  },
  natural: {
    fondo: "#f1f3e4", alterno: "#dce8ce", tinta: "#213b29", suave: "#45624a", acento: "#32603d",
    tarjeta: "#fcfdf6", foto: "#e8eedb", borde: "#c8d7ba", precio: "#e1ebd3", radio: 42, titulo: "serif",
  },
} as const;

const segmentador = new Intl.Segmenter("es-CL", { granularity: "grapheme" });
const porcentaje = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 4 });
type Estilo = typeof estilos[keyof typeof estilos];
type Caja = { x: number; y: number; w: number; h: number };
type Linea = DetallePromocion["componentes"][number];

function limpio(valor: string) {
  return valor.normalize("NFC").replace(/[\p{Cc}\p{Cf}\uFFFE\uFFFF]/gu, " ").replace(/\s+/gu, " ").trim();
}

function escapar(valor: string) {
  return valor.replace(/[&<>"']/g, (caracter) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;",
  })[caracter]!);
}

function anchoEstimado(valor: string) {
  let ancho = 0;
  for (const letra of valor) {
    if (/[ilI.,:;!'’| ]/u.test(letra)) ancho += .37;
    else if (/[MW@%&]/u.test(letra)) ancho += 1.05;
    else if (/[A-Z0-9ÁÉÍÓÚÑ]/u.test(letra)) ancho += .78;
    else if (/\p{Script=Latin}|[-–…]/u.test(letra)) ancho += .67;
    else ancho += 1.16;
  }
  return ancho;
}

function recortar(valor: string, capacidad: number) {
  if (anchoEstimado(valor) <= capacidad) return valor;
  let resultado = "";
  for (const { segment } of segmentador.segment(valor)) {
    if (anchoEstimado(resultado + segment + "…") > capacidad) break;
    resultado += segment;
  }
  return resultado.trimEnd() + "…";
}

function envolver(valor: string, capacidad: number) {
  if (!valor) return [];
  const lineas: string[] = [];
  let actual = "";
  for (const palabra of valor.split(" ")) {
    const candidata = actual ? `${actual} ${palabra}` : palabra;
    if (anchoEstimado(candidata) <= capacidad) {
      actual = candidata;
      continue;
    }
    if (actual) lineas.push(actual);
    actual = "";
    for (const { segment } of segmentador.segment(palabra)) {
      if (actual && anchoEstimado(actual + segment) > capacidad) {
        lineas.push(actual);
        actual = "";
      }
      actual += segment;
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

function texto(valor: string, x: number, y: number, px: number, color: string, peso = 500, familia = "sans-serif", tachado = false) {
  return `<text x="${x}" y="${y}" font-family="${familia}" font-size="${px}" font-weight="${peso}" fill="${color}"${tachado ? ' text-decoration="line-through"' : ""}>${escapar(valor)}</text>`;
}

function parrafo(valor: string, x: number, y: number, ancho: number, maxLineas: number, px: number, minPx: number, color: string, peso = 500, familia = "sans-serif") {
  let lineas = envolver(valor, ancho / px);
  while (lineas.length > maxLineas && px > minPx) {
    px -= 1;
    lineas = envolver(valor, ancho / px);
  }
  const visibles = lineas.slice(0, maxLineas);
  if (lineas.length > maxLineas) {
    visibles[maxLineas - 1] = recortar(lineas.slice(maxLineas - 1).join(" "), ancho / px);
  }
  const paso = Math.ceil(px * 1.14);
  return {
    svg: visibles.map((linea, i) => texto(linea, x, y + px + i * paso, px, color, peso, familia)).join(""),
    alto: visibles.length * paso,
  };
}

function rectangulo({ x, y, w, h }: Caja, fondo: string, radio = 0, borde = "none") {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radio}" fill="${fondo}" stroke="${borde}"/>`;
}

function fondoPublicidad(ancho: number, alto: number, plantilla: OpcionesPublicidad["plantilla"], e: Estilo) {
  const base = rectangulo({ x: 0, y: 0, w: ancho, h: alto }, e.fondo);
  if (plantilla === "premium") {
    return base + `<path d="M32 32H${ancho - 32}V${alto - 32}H32Z" fill="none" stroke="${e.borde}" stroke-width="2"/>`;
  }
  if (plantilla === "comercial") {
    return base + `<path d="M${ancho * .54} 0H${ancho}V${alto}H${ancho * .22}Z" fill="${e.alterno}"/><path d="M0 0H${ancho}V14H0Z" fill="${e.acento}"/>`;
  }
  return base + `<path d="M${ancho * .62} 0Q${ancho * .67} ${alto * .23} ${ancho} ${alto * .27}V0Z M0 ${alto * .72}Q${ancho * .34} ${alto * .82} ${ancho * .36} ${alto}H0Z" fill="${e.alterno}"/>`;
}

function precios(caja: Caja, resumen: ResumenPrecio, opciones: OpcionesPublicidad, e: Estilo, horizontal: boolean) {
  const { x, y, w } = caja;
  const ahorro = opciones.ahorro && BigInt(resumen.ahorro_clp) > BigInt(0) ? `Ahorras ${dineroPromocion(resumen.ahorro_clp)}` : "";
  const descuento = Number(resumen.descuento_efectivo_porcentaje);
  const beneficios = [
    opciones.descuento && descuento > 0 ? `${porcentaje.format(descuento)}% de descuento` : "",
    ahorro,
  ].filter(Boolean);
  let svg = rectangulo(caja, e.precio, e.radio);
  svg += texto("Precio promocional", x + 30, y + 41, 25, e.suave, 700);

  const precio = dineroPromocion(resumen.total_promocional_clp);
  const anchoPrecio = horizontal || !beneficios.length ? w - 60 : Math.floor(w * .58) - 30;
  const px = Math.min(85, Math.floor(anchoPrecio / anchoEstimado(precio)));
  svg += texto(precio, x + 26, y + 132, px, e.acento, 800);
  if (opciones.original) {
    svg += texto("Antes", x + 30, y + 171, 25, e.suave);
    svg += texto(dineroPromocion(resumen.total_original_clp), x + 115, y + 171, 27, e.suave, 700, "sans-serif", true);
  }

  const bx = horizontal ? x + 30 : x + Math.floor(w * .61);
  const by = horizontal ? y + (opciones.original ? 214 : 179) : y + (beneficios.length === 1 ? 113 : 95);
  beneficios.forEach((beneficio, i) => {
    svg += texto(beneficio, bx, by + i * 43, 29, e.tinta, 700);
  });
  return svg;
}

function cajasProductos(area: Caja, cantidad: number, columnasMax: number) {
  const columnas = Math.min(cantidad, columnasMax);
  const filas = Math.ceil(cantidad / columnas);
  const espacio = 16;
  const w = Math.floor((area.w - espacio * (columnas - 1)) / columnas);
  const h = Math.floor((area.h - espacio * (filas - 1)) / filas);
  return Array.from({ length: cantidad }, (_, i) => {
    const fila = Math.floor(i / columnas);
    const visibles = Math.min(columnas, cantidad - fila * columnas);
    const desplazamiento = Math.floor((area.w - (visibles * w + (visibles - 1) * espacio)) / 2);
    return { x: area.x + desplazamiento + (i % columnas) * (w + espacio), y: area.y + fila * (h + espacio), w, h };
  });
}

async function tarjeta(caja: Caja, linea: Linea, ruta: string | null | undefined, e: Estilo, signal: AbortSignal) {
  const { x, y, w, h } = caja;
  const grande = h >= 370 && w >= 400;
  const pie = grande ? 126 : 85;
  const margen = 12;
  const marco = { x: x + margen, y: y + margen, w: w - 2 * margen, h: h - pie - margen };
  const foto = await cargarFotoPublicidad(ruta, marco.w - 12, marco.h - 12, signal);
  let svg = rectangulo(caja, e.tarjeta, e.radio, e.borde);
  svg += rectangulo(marco, foto ? "#ffffff" : e.foto, Math.min(e.radio - 8, 18));
  if (!foto) {
    const cx = Math.round(x + w / 2);
    const cy = Math.round(marco.y + marco.h / 2);
    svg += `<path d="M${cx - 15} ${cy - 12}h30v24h-30z M${cx - 10} ${cy + 6}l20 -12" stroke="#58735f" stroke-width="2" fill="none"/>`;
    svg += `<text x="${cx}" y="${cy + 34}" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#3e5846">Sin fotografía</text>`;
  }

  const nombre = limpio(linea.nombre_producto_snapshot);
  const presentacion = limpio(linea.nombre_presentacion_snapshot);
  const cantidad = formatearCantidadPreparacionEntrega(
    Number(linea.cantidad), linea.nombre_presentacion_snapshot, linea.unidad_snapshot, linea.modo_cantidad_snapshot,
  );
  const tamano = grande ? 34 : 24;
  const anchoTexto = w - 36;
  const nombreAjustado = parrafo(nombre, x + 18, y + h - pie + 2, anchoTexto, 1, tamano, grande ? 28 : 21, "#183b2b", 800);
  const presentacionAjustada = recortar(presentacion, anchoTexto / (grande ? 25 : 20));
  const pxCantidad = Math.min(grande ? 27 : 21, Math.floor(anchoTexto / anchoEstimado(cantidad)));
  svg += nombreAjustado.svg;
  svg += texto(presentacionAjustada, x + 18, y + h - (grande ? 50 : 37), grande ? 25 : 20, "#405d4a");
  svg += texto(cantidad, x + 18, y + h - (grande ? 17 : 12), pxCantidad, "#225d3d", 750);

  return {
    svg,
    capa: foto ? {
      input: foto.data,
      left: marco.x + Math.floor((marco.w - foto.info.width) / 2),
      top: marco.y + Math.floor((marco.h - foto.info.height) / 2),
    } : null,
  };
}

export function cantidadVisiblePublicidad(total: number, opciones: OpcionesPublicidad) {
  return Math.min(total, formatosPublicidad[opciones.formato][opciones.composicion]);
}

export async function componerPublicidad(
  version: NonNullable<DetallePromocion["version"]> & { resumen: ResumenPrecio },
  componentes: Linea[],
  fotos: Map<string, string | null>,
  opciones: OpcionesPublicidad,
  signal: AbortSignal,
) {
  const { ancho, alto } = formatosPublicidad[opciones.formato];
  const horizontal = opciones.formato === "horizontal";
  const cuadrado = opciones.formato === "cuadrado";
  const e = estilos[opciones.plantilla];
  const margen = 64;
  const w = horizontal ? 622 : ancho - 2 * margen;
  const tamanoLogo = cuadrado ? 76 : 96;
  const logo = await cargarLogoPublicidad(tamanoLogo, signal);
  let svg = fondoPublicidad(ancho, alto, opciones.plantilla, e);
  svg += texto("HIDRO LEUFÚ", margen + tamanoLogo + 20, margen + Math.round(tamanoLogo / 2) + 9, 25, e.tinta, 750);

  let y = cuadrado ? 146 : 172;
  const nombre = limpio(version.nombre);
  const personalizado = limpio(opciones.titulo);
  const titular = parrafo(personalizado || nombre, margen, y, w, horizontal ? 3 : 2, cuadrado ? 49 : 72, 38, e.tinta, 800, e.titulo);
  svg += titular.svg;
  y += titular.alto;
  if (personalizado && personalizado !== nombre) {
    const nombreVersion = parrafo(nombre, margen, y + 4, w, 2, cuadrado ? 23 : 29, 22, e.suave, 700);
    svg += nombreVersion.svg;
    y += nombreVersion.alto + 4;
  }
  const textoComercial = parrafo(limpio(opciones.texto), margen, y + 4, w, 2, cuadrado ? 23 : 27, 22, e.suave, 700);
  svg += textoComercial.svg;
  y += textoComercial.alto + (textoComercial.alto ? 4 : 0);

  if (opciones.descripcion && version.descripcion) {
    const descripcion = parrafo(limpio(version.descripcion.slice(0, 240)), margen, y + 4, w, horizontal ? 2 : 1, 23, 22, e.suave);
    svg += descripcion.svg;
    y += descripcion.alto + 4;
  }

  const bloquePrecio = { x: margen, y: alto - (horizontal ? 362 : cuadrado ? 255 : 292), w, h: horizontal ? 276 : cuadrado ? 185 : 204 };
  svg += precios(bloquePrecio, version.resumen, opciones, e, horizontal);
  svg += texto(opciones.contacto ? "Consulta en hidroleufu.cl" : "hidroleufu.cl", margen, alto - 40, 26, e.tinta, 700);

  const cantidad = cantidadVisiblePublicidad(componentes.length, opciones);
  const restantes = componentes.length - cantidad;
  const areaX = horizontal ? margen + w + 52 : margen;
  const areaY = horizontal ? margen : y + 22;
  const areaFin = horizontal ? alto - margen : bloquePrecio.y - 18;
  const area = { x: areaX, y: areaY, w: ancho - areaX - margen, h: areaFin - areaY - (restantes ? 42 : 0) };
  if (restantes) {
    svg += texto(`+${restantes} ${restantes === 1 ? "componente adicional" : "componentes adicionales"}`,
      area.x, areaFin - 4, 25, e.tinta, 700);
  }

  const cajas = cajasProductos(area, cantidad, horizontal && cantidad !== 4 ? 3 : 2);
  const capas: sharp.OverlayOptions[] = [{ input: logo, left: margen, top: margen }];
  // Por tandas: limita cuántos originales se decodifican simultáneamente.
  for (let i = 0; i < cajas.length; i += 2) {
    signal.throwIfAborted();
    const tarjetas = await Promise.allSettled(cajas.slice(i, i + 2).map((caja, j) => {
      const componente = componentes[i + j];
      return tarjeta(caja, componente, fotos.get(componente.producto_id), e, signal);
    }));
    for (const resultado of tarjetas) {
      if (resultado.status === "rejected") throw resultado.reason;
      svg += resultado.value.svg;
      if (resultado.value.capa) capas.push(resultado.value.capa);
    }
  }

  signal.throwIfAborted();
  return sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${ancho}" height="${alto}" viewBox="0 0 ${ancho} ${alto}">${svg}</svg>`))
    .composite(capas).timeout({ seconds: 5 }).png({ compressionLevel: 6 }).toBuffer();
}
