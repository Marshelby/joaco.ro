import "server-only";

import sharp from "sharp";

import { dineroPromocion, type DetallePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";

import { cargarFotoPublicidad } from "./fotografias";
import { dimensionesPublicidad, type IdPlantilla } from "./opciones";
import { composiciones, ErrorPublicidad, zonasPublicidad, type Caja } from "./plantillas";
import { ajustarTexto, type OpcionesTipograficas } from "./tipografia";

type Linea = DetallePromocion["componentes"][number];
type Configuracion = typeof composiciones[IdPlantilla];
type ReglasProductos = Pick<Configuracion["reglas"],
  "separacionX" | "separacionY" | "anchoMinimoFoto" | "altoMinimoFoto" | "ladoSuma" | "filasPorCantidad">;
type ConfiguracionProductos = {
  colores: Pick<Configuracion["colores"], "tinta" | "acento">;
  reglas: ReglasProductos;
  ladoFotoCircular?: number;
};
type Imagen = NonNullable<Awaited<ReturnType<typeof ajustarTexto>>>;
type FilaEtiqueta = Imagen[];

type ProductoCompuesto = {
  id: string;
  nombre: string;
  foto: Caja;
  textos: sharp.OverlayOptions[];
};

const numeroCantidad = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });
const altoMinimoEtiqueta = 52;
const separacionFoto = 8;
const espacioEntreEtiquetas = 5;

function limpiar(valor: string) {
  return valor.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/gu, " ").trim();
}

export function centrar(imagen: Imagen, caja: Caja): sharp.OverlayOptions {
  return {
    input: imagen.data,
    left: caja.x + Math.floor((caja.w - imagen.info.width) / 2),
    top: caja.y + Math.floor((caja.h - imagen.info.height) / 2),
  };
}

export async function texto(caja: Caja, valor: string, max: number, min: number, color: string, opciones?: OpcionesTipograficas) {
  const imagen = await ajustarTexto(valor, caja.w, caja.h, max, min, color, opciones);
  if (!imagen) throw new ErrorPublicidad(`Este texto no cabe con un tamaño legible en la plantilla: «${valor}».`);
  return centrar(imagen, caja);
}

function superficie(caja: Caja, fondo: string, radio: number, borde?: string): sharp.OverlayOptions {
  const { x, y, w, h } = caja;
  const contorno = borde ? ` stroke="${borde}" stroke-width="2"` : "";
  return {
    input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
      <rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="${radio}" fill="${fondo}"${contorno}/>
    </svg>`),
    left: x,
    top: y,
  };
}

async function reservarPrecios(caja: Caja, resumen: ResumenPrecio, colores: Configuracion["colores"], numerar: boolean) {
  const ahorro = BigInt(resumen.ahorro_clp) > BigInt(0) ? `Ahorras ${dineroPromocion(resumen.ahorro_clp)}` : null;

  const altoNumeracion = numerar ? 28 : 0;
  const altoTarjeta = ahorro ? 206 : 164;
  if (altoTarjeta + altoNumeracion > caja.h) {
    throw new ErrorPublicidad("El bloque económico excede el área segura de la plantilla.");
  }

  const tarjeta = { ...caja, y: caja.y + caja.h - altoTarjeta, h: altoTarjeta };
  const inicio = tarjeta.y - altoNumeracion;
  const interior = { x: tarjeta.x + 22, w: tarjeta.w - 44 };
  const antes = { ...interior, y: tarjeta.y + 14, h: 32 };
  const precio = { ...interior, y: tarjeta.y + 47, h: 107 };
  const franja = { ...interior, y: tarjeta.y + 154, h: 40 };
  const capas = [
    superficie(tarjeta, colores.verdeOscuro, 32),
    await texto(antes, `Antes ${dineroPromocion(resumen.total_original_clp)}`, 27, 22, colores.crema,
      { negrita: false, tachado: true }),
    await texto(precio, dineroPromocion(resumen.total_promocional_clp), 126, 36, colores.amarillo, { precio: true }),
  ];
  if (ahorro) {
    capas.push(
      superficie(franja, colores.amarillo, 20),
      await texto({ ...franja, x: franja.x + 12, w: franja.w - 24 }, ahorro, 39, 24, colores.verdeOscuro,
        { negrita: true }),
    );
  }
  return { inicio, capas, numeracion: { ...caja, y: inicio, h: altoNumeracion } };
}

function areaProductos(zona: Caja, inicioPrecios: number, reglas: Configuracion["reglas"]): Caja {
  return { ...zona, h: Math.min(zona.h, inicioPrecios - reglas.separacionPrecio - zona.y) };
}

export function filasEquilibradas(cantidad: number, columnas: number) {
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

function geometria(area: Caja, filas: number[], reglas: ReglasProductos) {
  const { separacionX, separacionY, anchoMinimoFoto, altoMinimoFoto } = reglas;
  const columnas = Math.max(...filas);
  const w = Math.floor((area.w - (columnas - 1) * separacionX) / columnas);
  const h = Math.floor((area.h - (filas.length - 1) * separacionY) / filas.length);
  if (w - 12 < anchoMinimoFoto || h < altoMinimoFoto + altoMinimoEtiqueta + separacionFoto) return null;

  const celdas: Caja[] = [];
  const inicioY = area.y + Math.floor((area.h - filas.length * h - (filas.length - 1) * separacionY) / 2);
  filas.forEach((ocupadas, fila) => {
    const inicioX = area.x + Math.floor((area.w - ocupadas * w - (ocupadas - 1) * separacionX) / 2);
    const y = inicioY + fila * (h + separacionY);
    for (let i = 0; i < ocupadas; i += 1) {
      const x = inicioX + i * (w + separacionX);
      celdas.push({ x, y, w, h });
    }
  });
  return celdas;
}

function pesoPublicidad(cantidad: string, contenido: string) {
  // Las presentaciones de peso fijo se compran en cantidades enteras.
  const [entero, decimal = ""] = contenido.split(".");
  const milesimas = BigInt(entero + decimal.padEnd(3, "0")) * BigInt(cantidad.split(".")[0]);
  const kg = (milesimas / BigInt(1000)).toLocaleString("es-CL");
  const fraccion = (milesimas % BigInt(1000)).toString().padStart(3, "0").replace(/0+$/, "");
  return fraccion ? `${kg},${fraccion} kilos` : `${kg} ${milesimas === BigInt(1000) ? "kilo" : "kilos"}`;
}

function quitarFormatoRedundante(nombre: string, formato: string) {
  const variantes = formato === "unidad" ? "unidades|unidad" : `${formato}s?`;
  const patron = `(?:${variantes})`;
  // Un formato al borde del nombre o ante su medida final funciona como descriptor.
  const prefijo = new RegExp(`^${patron}\\s+(?:de\\s+)?`, "iu");
  const sufijo = new RegExp(`\\s+${patron}(?=$|\\s+\\d+(?:[.,]\\d+)?\\s*(?:kg|kilos?|und\\.?|unidades?)$)`, "iu");
  const sinPrefijo = nombre.replace(prefijo, "");
  return (sinPrefijo === nombre ? nombre.replace(sufijo, "") : sinPrefijo).trim() || nombre;
}

export function textoComercial(linea: Linea) {
  const modo = linea.modo_cantidad_snapshot;
  const unidad = linea.unidad_snapshot.trim().toUpperCase();
  const cantidad = Number(linea.cantidad);
  const presentacion = limpiar(linea.nombre_presentacion_snapshot);
  const nombre = limpiar(linea.nombre_producto_snapshot);
  let etiquetaProducto = nombre;
  let detalle: string;
  if (modo === "presentacion_cerrada") {
    // Usa el mismo reconocimiento de formatos que asigna el modo en la cotización.
    const formato = presentacion.toLocaleLowerCase("es-CL").match(/saco|malla|caja|paquete|docena/)?.[0];
    const etiqueta = cantidad === 1 ? (formato ?? "presentación") : (formato ? `${formato}s` : "presentaciones");
    detalle = `${numeroCantidad.format(cantidad)} ${etiqueta}`;
    if (formato) etiquetaProducto = quitarFormatoRedundante(nombre, formato);
  } else if (modo === "unidad" && unidad === "KG") {
    detalle = pesoPublicidad(linea.cantidad, linea.cantidad_presentacion_snapshot);
  } else if (modo === "kg_fraccionable") {
    detalle = `${numeroCantidad.format(cantidad)} ${cantidad === 1 ? "kilo" : "kilos"}`;
  } else {
    detalle = `${numeroCantidad.format(cantidad)} ${cantidad === 1 ? "unidad" : "unidades"}`;
    etiquetaProducto = quitarFormatoRedundante(nombre, "unidad");
  }

  if (modo !== "presentacion_cerrada" && unidad === "KG") {
    const pesoFinal = nombre.match(/\s+(\d+(?:[.,]\d+)?)\s*kg$/iu);
    if (pesoFinal && Number(pesoFinal[1].replace(",", ".")) === Number(linea.cantidad_presentacion_snapshot)) {
      etiquetaProducto = nombre.slice(0, -pesoFinal[0].length).trimEnd();
    }
  }
  return { id: linea.producto_id, nombre, etiqueta: etiquetaProducto, detalle: `${detalle} de` };
}

function altoFilaEtiqueta(fila: FilaEtiqueta) {
  return Math.max(...fila.map((imagen) => imagen.info.height));
}

export function prepararEtiquetas(config: ConfiguracionProductos) {
  const cache = new Map<string, Promise<FilaEtiqueta[] | null>>();
  const { colores, reglas } = config;
  return (producto: ReturnType<typeof textoComercial>, caja: Caja) => {
    const ancho = caja.w - 12;
    const disponible = caja.h - reglas.altoMinimoFoto - separacionFoto - espacioEntreEtiquetas;
    const clave = JSON.stringify([producto.etiqueta, producto.detalle, ancho, disponible]);
    const guardado = cache.get(clave);
    if (guardado) return guardado;

    const preparar = async (): Promise<FilaEtiqueta[] | null> => {
      const grande = caja.h >= 300;
      const compacto = caja.h < 190;
      const maxDetalle = grande ? 46 : compacto ? 32 : 39;
      const maxNombre = grande ? 36 : compacto ? 25 : 31;
      const altoDetalle = Math.min(disponible - 24, grande ? 64 : 52);
      const medirNombre = (valor: string, anchoMaximo: number, alto: number, max: number) =>
        ajustarTexto(valor, anchoMaximo, alto, max, 20, colores.tinta, { negrita: false });

      for (const max of [maxDetalle, 22]) {
        const detalle = await ajustarTexto(producto.detalle, ancho, altoDetalle, max, 22, colores.acento);
        if (!detalle) return null;
        const nombre = await medirNombre(producto.etiqueta, ancho, disponible - detalle.info.height,
          max === 22 ? 20 : maxNombre);
        if (nombre) return [[detalle], [nombre]];
        if (max !== 22) continue;

        if (config.ladoFotoCircular) {
          const nombreEnvuelto = await ajustarTexto(producto.etiqueta, ancho, disponible - detalle.info.height,
            20, 20, colores.tinta, { negrita: false, envolver: true });
          if (nombreEnvuelto) return [[detalle], [nombreEnvuelto]];
        }

        // Si el nombre completo no cabe en la segunda línea, empieza junto a la cantidad.
        const palabras = producto.etiqueta.split(" ");
        const anchoRestante = ancho - detalle.info.width - espacioEntreEtiquetas;
        for (let i = 1; i < palabras.length && anchoRestante > 0; i += 1) {
          const inicio = await medirNombre(palabras.slice(0, i).join(" "), anchoRestante, detalle.info.height, 20);
          if (!inicio) break;
          const final = await medirNombre(palabras.slice(i).join(" "), ancho, disponible - detalle.info.height, 20);
          if (final) return [[detalle, inicio], [final]];
        }
      }
      return null;
    };
    const etiquetas = preparar();
    cache.set(clave, etiquetas);
    return etiquetas;
  };
}

export async function distribuirProductos(
  productos: ReturnType<typeof textoComercial>[],
  area: Caja,
  config: ConfiguracionProductos,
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
    const celdas = geometria(area, filas, reglas);
    if (!celdas) continue;

    const preparados: ProductoCompuesto[] = [];
    for (const [i, caja] of celdas.entries()) {
      const producto = productos[i];
      const impreso = await etiquetas(producto, caja);
      if (!impreso) break;

      const altoEtiqueta = Math.max(altoMinimoEtiqueta,
        impreso.reduce((total, fila) => total + altoFilaEtiqueta(fila), 0) + espacioEntreEtiquetas);
      const altoFoto = caja.h - altoEtiqueta - separacionFoto;
      const anchoFoto = config.ladoFotoCircular ??
        Math.min(caja.w - 12, Math.max(reglas.anchoMinimoFoto, Math.floor(altoFoto * 1.55)));
      if (altoFoto < reglas.altoMinimoFoto) break;
      const altoImagen = config.ladoFotoCircular ?? altoFoto;
      let yTexto = caja.y + altoImagen + separacionFoto;
      const textos = impreso.flatMap((fila) => {
        const h = altoFilaEtiqueta(fila);
        const anchoFila = fila.reduce((total, imagen) => total + imagen.info.width, 0) +
          (fila.length - 1) * espacioEntreEtiquetas;
        let x = caja.x + Math.floor((caja.w - anchoFila) / 2);
        const capas = fila.map((imagen) => {
          const w = imagen.info.width;
          const capa = centrar(imagen, { x, y: yTexto, w, h });
          x += w + espacioEntreEtiquetas;
          return capa;
        });
        yTexto += h + espacioEntreEtiquetas;
        return capas;
      });
      preparados.push({
        id: producto.id,
        nombre: producto.nombre,
        foto: { x: caja.x + Math.floor((caja.w - anchoFoto) / 2), y: caja.y, w: anchoFoto, h: altoImagen },
        textos,
      });
    }
    if (preparados.length !== productos.length) continue;
    const superficies = preparados.map(({ foto }) => Math.min(foto.w, foto.h) * foto.h);
    const puntaje = Math.min(...superficies) + superficies.reduce((a, b) => a + b, 0) / superficies.length;
    const sumas = celdas.flatMap((izquierda, i) => {
      const derecha = celdas[i + 1];
      if (!derecha || izquierda.y !== derecha.y) return [];
      const borde = izquierda.x + izquierda.w;
      const altoCompartido = Math.min(preparados[i].foto.h, preparados[i + 1].foto.h);
      const lado = Math.min(reglas.ladoSuma, derecha.x - borde, altoCompartido);
      return [{
        x: borde + Math.floor((derecha.x - borde - lado) / 2),
        y: izquierda.y + Math.floor((altoCompartido - lado) / 2),
        w: lado, h: lado,
      }];
    });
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
    economia.capas.push(await texto(economia.numeracion, `Precio del pack completo  ·  Página ${pagina} de ${total}`, 22, 18, colores.tinta));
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

  // Las etiquetas pueden dejar alturas distintas. El marco común cabe en todas las cajas de la página.
  const marco = {
    ancho: Math.min(...plan.productos.map(({ foto }) => foto.w)),
    alto: Math.min(...plan.productos.map(({ foto }) => foto.h)),
    color: colores.acento,
    cantidad: plan.productos.length,
  };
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
      const { imagen, motivo } = await cargarFotoPublicidad(
        fotos.get(producto.id), ancho, alto, signal, producto.visible ? marco : undefined,
      );
      const pendiente = imagen ? null : `${producto.nombre} (${motivo})`;
      if (!producto.visible) return { pendiente, capas: [] };

      if (imagen) {
        return { pendiente: null, capas: [centrar(imagen, producto.foto), ...producto.textos] };
      }
      const w = Math.floor(ancho * .7);
      const h = Math.floor(alto * .78);
      const marcador = {
        x: producto.foto.x + Math.floor((ancho - w) / 2),
        y: producto.foto.y + Math.floor((alto - h) / 2),
        w, h,
      };
      return { pendiente, capas: [superficie(marcador, colores.fotoPendiente, 14, colores.bordeFoto), ...producto.textos] };
    }));
    for (const resultado of lote) {
      if (resultado.status === "rejected") throw resultado.reason;
      capas.push(...resultado.value.capas);
      if (resultado.value.pendiente) faltantes.add(resultado.value.pendiente);
    }
  }

  for (const caja of plan.sumas) {
    capas.push({
      input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${caja.w}" height="${caja.h}" viewBox="0 0 44 44">
        <rect x="2" y="2" width="40" height="40" rx="15" fill="${colores.amarillo}" stroke="${colores.verdeOscuro}" stroke-width="3"/>
        <path d="M12 22h20M22 12v20" fill="none" stroke="${colores.verdeOscuro}" stroke-width="6" stroke-linecap="round"/>
      </svg>`),
      left: caja.x,
      top: caja.y,
    });
  }
  const contacto = { ...plan.contacto, x: plan.contacto.x + 22, w: plan.contacto.w - 44 };
  capas.push(
    superficie(plan.contacto, colores.verdeOscuro, 29),
    await texto(contacto, "hidroleufu.cl   ·   +56 9 5487 8711", 32, 24, colores.contacto),
  );

  const { ancho, alto } = dimensionesPublicidad;
  signal.throwIfAborted();
  const png = await fondo.resize(ancho, alto, { fit: "inside" }).composite(capas)
    .timeout({ seconds: 5 }).png({ compressionLevel: 9, adaptiveFiltering: true }).toBuffer();
  if (png.length > 4_400_000) {
    throw new ErrorPublicidad("El PNG excede el tamaño de respuesta permitido. Revisa la plantilla y sus imágenes.");
  }
  return { png, faltantes: [...faltantes] };
}
