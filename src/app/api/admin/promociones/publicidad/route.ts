import { exigirSesionAdminPromociones, obtenerDetallePromocion, obtenerFotosComponentesPromocion } from "@/lib/admin/promociones";
import { componerPublicidad, planificarPublicidad } from "@/lib/admin/publicidad-promociones/motor";
import { idPlantillaPublicidad, solicitudPublicidad } from "@/lib/admin/publicidad-promociones/opciones";
import { cargarPlantillaPublicidad, ErrorPublicidad } from "@/lib/admin/publicidad-promociones/plantillas";

export const runtime = "nodejs";
export const maxDuration = 35;

const limiteSolicitud = 4096;
const sinCache = { "Cache-Control": "private, no-store" };
let generacionesActivas = 0;
let miniaturasActivas = 0;

function errorPublicidad(mensaje: string, status: number, paginas?: number) {
  const headers = new Headers(sinCache);
  if (paginas) headers.set("X-Paginas-Publicidad", String(paginas));
  return Response.json({ mensaje }, { status, headers });
}

async function leerSolicitud(request: Request, signal: AbortSignal): Promise<unknown> {
  if (!request.body || Number(request.headers.get("content-length")) > limiteSolicitud) return null;
  const lector = request.body.getReader();
  const cancelar = () => { void lector.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancelar, { once: true });
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await lector.read();
      if (done) break;
      total += value.byteLength;
      if (total > limiteSolicitud) return null;
      partes.push(value);
    }
    signal.throwIfAborted();
    return JSON.parse(Buffer.concat(partes, total).toString("utf8"));
  } catch {
    return null;
  } finally {
    signal.removeEventListener("abort", cancelar);
    cancelar();
  }
}

export async function GET(request: Request) {
  const plantilla = idPlantillaPublicidad.safeParse(new URL(request.url).searchParams.get("plantilla"));
  if (!plantilla.success) return errorPublicidad("Selecciona una plantilla disponible.", 400);

  const supabase = await exigirSesionAdminPromociones();
  if (miniaturasActivas >= 4) return errorPublicidad("Hay otras miniaturas en proceso. Intenta nuevamente.", 429);
  miniaturasActivas += 1;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(9_000)]);
  try {
    const fondo = await cargarPlantillaPublicidad(supabase, plantilla.data, signal);
    const miniatura = await fondo.resize(216, 288, { fit: "inside" }).timeout({ seconds: 3 }).webp({ quality: 85 }).toBuffer();
    signal.throwIfAborted();
    return new Response(new Uint8Array(miniatura), {
      headers: { ...sinCache, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  } catch (error) {
    if (signal.aborted) return errorPublicidad("La carga de la plantilla excedió el tiempo disponible.", 504);
    if (error instanceof ErrorPublicidad) return errorPublicidad(error.message, error.status);
    return errorPublicidad("No se pudo cargar la miniatura de la plantilla.", 500);
  } finally {
    miniaturasActivas -= 1;
  }
}

export async function POST(request: Request) {
  const tipo = request.headers.get("content-type")?.split(";")[0].trim();
  const origen = request.headers.get("sec-fetch-site");
  if (tipo !== "application/json" || (origen && origen !== "same-origin")) {
    return errorPublicidad("Solicitud de generación inválida.", 415);
  }

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(28_000)]);
  const supabase = await exigirSesionAdminPromociones();
  const entrada = solicitudPublicidad.safeParse(await leerSolicitud(request, signal));
  if (signal.aborted) return errorPublicidad("La solicitud excedió el tiempo disponible.", 504);
  if (!entrada.success) return errorPublicidad("Selecciona una plantilla y una página válidas.", 400);
  if (generacionesActivas >= 2) return errorPublicidad("Hay otras imágenes en proceso. Intenta nuevamente.", 429);

  generacionesActivas += 1;
  let paginas: number | undefined;
  try {
    const { id, version: versionSolicitada, plantilla, pagina } = entrada.data;
    const versionId = versionSolicitada.toLowerCase();
    const lectura = { supabase, signal };
    const detalle = await obtenerDetallePromocion(id, versionId, lectura);
    const version = detalle?.version;
    if (!detalle || version?.id !== versionId || !version.publicadaEn || !version.resumen || !detalle.componentes.length) {
      return errorPublicidad("No se encontró una versión publicada con precios y componentes.", 404);
    }

    const plan = await planificarPublicidad(detalle.componentes, version.resumen, plantilla, pagina, signal);
    paginas = plan.paginas;
    const fondo = await cargarPlantillaPublicidad(supabase, plantilla, signal);
    const fotos = await obtenerFotosComponentesPromocion(detalle.componentes.map((linea) => linea.producto_id), {
      ...lectura, exigirLectura: true,
    });
    const { png, faltantes } = await componerPublicidad(fondo, plan, detalle.componentes, fotos, plantilla, signal);
    signal.throwIfAborted();

    const estado = detalle.activaId === versionId ? "vigente" : detalle.activaId ? "historica" : "inactiva";
    const headers = {
      ...sinCache,
      "X-Content-Type-Options": "nosniff",
      "X-Estado-Promocion": estado,
      "X-Paginas-Publicidad": String(plan.paginas),
    };
    const bytes = new Uint8Array(png);
    if (faltantes.length) {
      const provisional = new FormData();
      provisional.append("vista", new Blob([bytes], { type: "image/png" }), "vista-previa.png");
      provisional.append("faltantes", JSON.stringify(faltantes));
      return new Response(provisional, { headers });
    }
    return new Response(bytes, {
      headers: {
        ...headers,
        "Content-Type": "image/png",
        "Content-Disposition": `inline; filename="hidro-leufu-${id}-v${version.numero}-${plantilla}-p${pagina}.png"`,
      },
    });
  } catch (error) {
    if (signal.aborted) return errorPublicidad("La generación excedió el tiempo disponible. Intenta nuevamente.", 504, paginas);
    if (error instanceof ErrorPublicidad) return errorPublicidad(error.message, error.status, paginas);
    console.error("Error de composición publicitaria", error instanceof Error ? error.name : "Error");
    return errorPublicidad("No se pudo generar la imagen. Intenta nuevamente.", 500, paginas);
  } finally {
    generacionesActivas -= 1;
  }
}
