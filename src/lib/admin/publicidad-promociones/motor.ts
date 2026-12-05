import "server-only";

import sharp from "sharp";

import { dineroPromocion, type DetallePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

import { cargarFotoPublicidad } from "./fotografias";
import { dimensionesPublicidad, type IdPlantilla } from "./opciones";
import { composiciones, ErrorPublicidad, zonasPublicidad, type Caja } from "./plantillas";
import { ajustarTexto, type OpcionesTipograficas } from "./tipografia";

type Linea = DetallePromocion["componentes"][number];
type Configuracion = typeof composiciones[IdPlantilla];
type Imagen = NonNullable<Awaited<ReturnType<typeof ajustarTexto>>>;

type ProductoCompuesto = {
  id: string;
  nombre: string;
  foto: Caja;
  textos: sharp.OverlayOptions[];
};

const porcentaje = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 4 });
const altoMinimoEtiqueta = 44;
const separacionFoto = 5;

function limpiar(valor: string) {
  return valor.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();
}

function centrar(imagen: Imagen, caja: Caja): sharp.OverlayOptions {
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

async function reservarPrecios(caja: Caja, resumen: ResumenPrecio, colores: Configuracion["colores"], numerar: boolean) {
  const descuento = Number(resumen.descuento_efectivo_porcentaje);
  const beneficios = [
    descuento > 0 && `${porcentaje.format(descuento)}% de descuento`,
    BigInt(resumen.ahorro_clp) > BigInt(0) && `Ahorras ${dineroPromocion(resumen.ahorro_clp)}`,
  ].filter(Boolean).join("   ·   ");

  const filas = [
    { valor: "PRECIO DEL PACK COMPLETO", h: 29, max: 26, min: 21, color: colores.tinta },
    { valor: `Antes ${dineroPromocion(resumen.total_original_clp)}`, h: 34, max: 31, min: 23, color: colores.secundario, tachado: true },
    { valor: dineroPromocion(resumen.total_promocional_clp), h: 122, max: 116, min: 44, color: colores.acento },
  ];
  if (beneficios) filas.push({ valor: beneficios, h: 37, max: 31, min: 21, color: colores.tinta });

  const altoNumeracion = numerar ? 27 : 0;
  const separacion = 5;
  const alto = filas.reduce((total, fila) => total + fila.h + separacion, altoNumeracion);
  if (alto > caja.h) throw new ErrorPublicidad("El bloque económico excede el área segura de la plantilla.");

  const inicio = caja.y + caja.h - alto;
  let y = inicio + altoNumeracion;
  const capas = await Promise.all(filas.map((fila) => {
    const cajaFila = { ...caja, y, h: fila.h };
    y += fila.h + separacion;
    return texto(cajaFila, fila.valor, fila.max, fila.min, fila.color, { tachado: fila.tachado });
  }));
  return { inicio, capas, numeracion: { ...caja, y: inicio, h: altoNumeracion } };
}

function areaProductos(zona: Caja, inicioPrecios: number, reglas: Configuracion["reglas"]): Caja {
  return { ...zona, h: Math.min(zona.h, inicioPrecios - reglas.separacionPrecio - zona.y) };
}

function filasEquilibradas(cantidad: number, columnas: number) {
  const filas = Math.ceil(cantidad / columnas);
  const base = Math.floor(cantidad / filas);
  return Array.from({ length: filas }, (_, i) => base + Number(i < cantidad % filas));
}

function distribuciones(cantidad: number, columnasMaximas: number): number[][] {
  switch (cantidad) {
    case 1: return [[1]];
    case 2: return [[2]];
    case 3: return [[3], [2, 1]];
    case 4: return [[2, 2]];
    case 5: return [[3, 2], [2, 2, 1]];
    case 6: return [[3, 3]];
    case 7: return [[3, 2, 2], [3, 3, 1]];
    case 8: return [[3, 3, 2]];
    case 9: return [[3, 3, 3]];
    default: return Array.from({ length: columnasMaximas }, (_, i) => filasEquilibradas(cantidad, columnasMaximas - i));
  }
}

function geometria(area: Caja, filas: number[], reglas: Configuracion["reglas"]) {
  const { separacionX, separacionY, anchoMinimoFoto, altoMinimoFoto } = reglas;
  const columnas = Math.max(...filas);
  const w = Math.floor((area.w - (columnas - 1) * separacionX) / columnas);
  const h = Math.floor((area.h - (filas.length - 1) * separacionY) / filas.length);
  if (w - 12 < anchoMinimoFoto || h < altoMinimoFoto + altoMinimoEtiqueta + separacionFoto) return null;

  const celdas: Caja[] = [];
  const interiores: Caja[] = [];
  const entreFilas: Caja[] = [];
  const inicioY = area.y + Math.floor((area.h - filas.length * h - (filas.length - 1) * separacionY) / 2);
  filas.forEach((ocupadas, fila) => {
    const inicioX = area.x + Math.floor((area.w - ocupadas * w - (ocupadas - 1) * separacionX) / 2);
    const y = inicioY + fila * (h + separacionY);
    for (let i = 0; i < ocupadas; i += 1) {
      const x = inicioX + i * (w + separacionX);
      celdas.push({ x, y, w, h });
      if (i < ocupadas - 1) interiores.push({ x: x + w, y, w: separacionX, h });
    }
    if (fila < filas.length - 1) entreFilas.push({ x: area.x, y: y + h, w: area.w, h: separacionY });
  });
  return { celdas, interiores, entreFilas };
}

function textoComercial(linea: Linea) {
  const nombre = limpiar(linea.nombre_producto_snapshot);
  const presentacion = limpiar(linea.nombre_presentacion_snapshot);
  const cantidad = formatearCantidadPreparacionEntrega(
    Number(linea.cantidad), linea.nombre_presentacion_snapshot, linea.unidad_snapshot, linea.modo_cantidad_snapshot,
  );
  const normalizar = (valor: string) => valor.toLocaleLowerCase("es-CL").replace(/\s+/gu, "");
  const unidadCantidad = cantidad.slice(cantidad.indexOf(" ") + 1);
  const equivalentes = [nombre, cantidad, unidadCantidad].map(normalizar);
  const distinta = presentacion && !equivalentes.includes(normalizar(presentacion));
  return { id: linea.producto_id, nombre, detalle: distinta ? `${presentacion} · ${cantidad}` : cantidad };
}

function prepararEtiquetas(config: Configuracion) {
  const cache = new Map<string, Promise<{ nombre: Imagen; detalle: Imagen } | null>>();
  const { colores, reglas } = config;
  return (producto: ReturnType<typeof textoComercial>, caja: Caja) => {
    const ancho = caja.w - 12;
    const disponible = caja.h - reglas.altoMinimoFoto - separacionFoto - 4;
    const clave = JSON.stringify([producto.nombre, producto.detalle, ancho, disponible]);
    const guardado = cache.get(clave);
    if (guardado) return guardado;

    const preparar = async () => {
      const grande = caja.h >= 300;
      const compacto = caja.h < 190;
      const maxDetalle = grande ? 29 : compacto ? 21 : 24;
      const altoDetalle = Math.min(disponible - 24, grande ? 60 : 48);
      for (const max of [maxDetalle, 20]) {
        const detalle = await ajustarTexto(producto.detalle, ancho, altoDetalle, max, 20, colores.secundario, { envolver: true });
        if (!detalle) return null;
        const nombre = await ajustarTexto(producto.nombre, ancho, Math.min(disponible - detalle.info.height, grande ? 100 : 68),
          grande ? 36 : compacto ? 26 : 30, 23, colores.tinta, { envolver: true });
        if (nombre) return { nombre, detalle };
      }
      return null;
    };
    const etiquetas = preparar();
    cache.set(clave, etiquetas);
    return etiquetas;
  };
}

async function distribuirProductos(
  productos: ReturnType<typeof textoComercial>[],
  area: Caja,
  config: Configuracion,
  etiquetas: ReturnType<typeof prepararEtiquetas>,
  columnasMaximas: number,
  signal: AbortSignal,
) {
  const { reglas } = config;
  const alternativas = reglas.filasPorCantidad?.[productos.length] ?? distribuciones(productos.length, columnasMaximas);
  let mejor: { productos: ProductoCompuesto[]; sumas: Caja[]; puntaje: number } | null = null;
  for (const filas of alternativas) {
    signal.throwIfAborted();
    if (filas.some((cantidad) => cantidad < 1 || !Number.isInteger(cantidad)) ||
        filas.reduce((total, cantidad) => total + cantidad, 0) !== productos.length) continue;
    const candidato = geometria(area, filas, reglas);
    if (!candidato) continue;

    const preparados: ProductoCompuesto[] = [];
    for (const [i, caja] of candidato.celdas.entries()) {
      const producto = productos[i];
      const impreso = await etiquetas(producto, caja);
      if (!impreso) break;

      const altoEtiqueta = Math.max(altoMinimoEtiqueta, impreso.nombre.info.height + impreso.detalle.info.height + 4);
      const altoFoto = caja.h - altoEtiqueta - separacionFoto;
      const anchoFoto = Math.min(caja.w - 12, Math.max(reglas.anchoMinimoFoto, Math.floor(altoFoto * 1.8)));
      if (altoFoto < reglas.altoMinimoFoto) break;
      const yTexto = caja.y + altoFoto + separacionFoto;
      preparados.push({
        id: producto.id,
        nombre: producto.nombre,
        foto: { x: caja.x + Math.floor((caja.w - anchoFoto) / 2), y: caja.y, w: anchoFoto, h: altoFoto },
        textos: [
          centrar(impreso.nombre, { ...caja, y: yTexto, h: impreso.nombre.info.height }),
          centrar(impreso.detalle, { ...caja, y: yTexto + impreso.nombre.info.height + 4, h: impreso.detalle.info.height }),
        ],
      });
    }
    if (preparados.length !== productos.length) continue;
    const superficies = preparados.map(({ foto }) => Math.min(foto.w, foto.h) * foto.h);
    const puntaje = Math.min(...superficies) + superficies.reduce((a, b) => a + b, 0) / superficies.length;
    const altoSuma = Math.min(...preparados.map(({ foto }) => foto.h));
    const sumas = [
      ...candidato.interiores.map((caja) => ({ ...caja, h: altoSuma })),
      ...candidato.entreFilas,
    ];
    if (!mejor || puntaje > mejor.puntaje) mejor = { productos: preparados, sumas, puntaje };
    if (productos.length === 3 && filas.length === 1) break;
  }
  return mejor;
}

function capacidadGeometrica(area: Caja, reglas: Configuracion["reglas"]) {
  const columnas = Math.floor((area.w + reglas.separacionX) / (reglas.anchoMinimoFoto + 12 + reglas.separacionX));
  const filas = Math.floor((area.h + reglas.separacionY) /
    (reglas.altoMinimoFoto + altoMinimoEtiqueta + separacionFoto + reglas.separacionY));
  return { columnas, total: columnas * filas };
}

export async function planificarPublicidad(
  componentes: Linea[], resumen: ResumenPrecio, plantilla: IdPlantilla, pagina: number, signal: AbortSignal,
) {
  const zonas = zonasPublicidad(plantilla);
  const config = composiciones[plantilla];
  const { reglas, colores } = config;
  const productos = componentes.map(textoComercial);
  const etiquetas = prepararEtiquetas(config);
  let economia = await reservarPrecios(zonas.precios, resumen, colores, false);
  const area = areaProductos(zonas.productos, economia.inicio, reglas);
  const capacidad = capacidadGeometrica(area, reglas);
  const completa = productos.length <= capacidad.total
    ? await distribuirProductos(productos, area, config, etiquetas, capacidad.columnas, signal)
    : null;

  if (completa) {
    if (pagina !== 1) throw new ErrorPublicidad("Esta página de la composición no existe.", 404);
    return { ...completa, paginas: 1, economia: economia.capas, contacto: zonas.contacto };
  }

  economia = await reservarPrecios(zonas.precios, resumen, colores, true);
  const areaPaginada = areaProductos(zonas.productos, economia.inicio, reglas);
  const limite = capacidadGeometrica(areaPaginada, reglas);
  if (limite.total <= 0) throw new ErrorPublicidad("La plantilla no reserva espacio suficiente para los productos.");

  type Distribucion = NonNullable<Awaited<ReturnType<typeof distribuirProductos>>>;
  const distribucionesProbadas = new Map<string, Promise<Distribucion | null>>();
  const particionesImposibles = new Set<string>();
  async function repartir(inicio: number, paginas: number): Promise<Distribucion[] | null> {
    if (!paginas) return inicio === productos.length ? [] : null;
    const clave = `${inicio}:${paginas}`;
    if (particionesImposibles.has(clave)) return null;
    const restantes = productos.length - inicio;
    const min = Math.max(1, restantes - (paginas - 1) * limite.total);
    const max = Math.min(limite.total, restantes - paginas + 1);
    const tamanos = Array.from({ length: Math.max(0, max - min + 1) }, (_, i) => max - i)
      .sort((a, b) => Math.abs(a - restantes / paginas) - Math.abs(b - restantes / paginas));
    for (const cantidad of tamanos) {
      const clavePagina = `${inicio}:${cantidad}`;
      let pendiente = distribucionesProbadas.get(clavePagina);
      if (!pendiente) {
        pendiente = distribuirProductos(productos.slice(inicio, inicio + cantidad), areaPaginada, config, etiquetas, limite.columnas, signal);
        distribucionesProbadas.set(clavePagina, pendiente);
      }
      const actual = await pendiente;
      if (!actual) continue;
      const siguientes = await repartir(inicio + cantidad, paginas - 1);
      if (siguientes) return [actual, ...siguientes];
    }
    particionesImposibles.add(clave);
    return null;
  }

  for (let total = Math.max(2, Math.ceil(productos.length / limite.total)); total <= productos.length; total += 1) {
    const paginas = await repartir(0, total);
    if (!paginas) continue;
    const actual = paginas[pagina - 1];
    if (!actual) throw new ErrorPublicidad("Esta página de la composición no existe.", 404);
    economia.capas.push(await texto(economia.numeracion, `Componentes del pack · ${pagina} de ${total}`, 23, 19, colores.secundario));
    return { ...actual, paginas: total, economia: economia.capas, contacto: zonas.contacto };
  }
  throw new ErrorPublicidad("Algún nombre o presentación no cabe con un tamaño legible en la plantilla.");
}

export async function componerPublicidad(
  fondo: sharp.Sharp,
  plan: Awaited<ReturnType<typeof planificarPublicidad>>,
  componentes: Linea[],
  fotos: Map<string, string | null>,
  plantilla: IdPlantilla,
  signal: AbortSignal,
) {
  const { colores } = composiciones[plantilla];
  const capas = [...plan.economia];
  const faltantes = new Set<string>();

  const visibles = new Set(plan.productos.map((producto) => producto.id));
  const otrasPaginas = new Map(componentes.filter((linea) => !visibles.has(linea.producto_id))
    .map((linea) => [linea.producto_id, limpiar(linea.nombre_producto_snapshot)] as const));
  const cargas = [
    ...plan.productos.map((producto) => ({ ...producto, visible: true as const })),
    ...Array.from(otrasPaginas, ([id, nombre]) => ({ id, nombre, visible: false as const })),
  ];

  for (let i = 0; i < cargas.length; i += 6) {
    signal.throwIfAborted();
    const lote = await Promise.allSettled(cargas.slice(i, i + 6).map(async (producto) => {
      const ancho = producto.visible ? producto.foto.w : 16;
      const alto = producto.visible ? producto.foto.h : 16;
      const { imagen, motivo } = await cargarFotoPublicidad(fotos.get(producto.id), ancho, alto, signal);
      const pendiente = imagen ? null : `${producto.nombre} (${motivo})`;
      if (!producto.visible) return { pendiente, capas: [] };

      if (imagen) return { pendiente: null, capas: [centrar(imagen, producto.foto), ...producto.textos] };
      const neutro = await sharp({ create: {
        width: Math.floor(ancho * .6), height: Math.floor(alto * .74), channels: 4, background: colores.fotoPendiente,
      } }).png().toBuffer({ resolveWithObject: true });
      return { pendiente, capas: [centrar(neutro, producto.foto), ...producto.textos] };
    }));
    for (const resultado of lote) {
      if (resultado.status === "rejected") throw resultado.reason;
      capas.push(...resultado.value.capas);
      if (resultado.value.pendiente) faltantes.add(resultado.value.pendiente);
    }
  }

  for (const caja of plan.sumas) capas.push(await texto(caja, "+", caja.h <= 28 ? 29 : 39, 24, colores.acento));
  capas.push(await texto(plan.contacto, "hidroleufu.cl   ·   +56 9 3620 8602", 30, 23, colores.contacto));

  const { ancho, alto } = dimensionesPublicidad;
  signal.throwIfAborted();
  const png = await fondo.resize(ancho, alto, { fit: "inside" }).composite(capas)
    .timeout({ seconds: 5 }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  if (png.length > 4_400_000) {
    throw new ErrorPublicidad("El PNG excede el tamaño de respuesta permitido. Revisa la plantilla y sus imágenes.");
  }
  return { png, faltantes: [...faltantes] };
}
