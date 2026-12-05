import { exigirSesionAdminPromociones, obtenerDetallePromocion, obtenerFotosComponentesPromocion } from "@/lib/admin/promociones";
import { cantidadVisiblePublicidad, componerPublicidad } from "@/lib/admin/publicidad-promociones/motor";
import { solicitudPublicidad } from "@/lib/admin/publicidad-promociones/opciones";

export const runtime = "nodejs";
export const maxDuration = 25;

const limiteSolicitud = 4096;
const sinCache = { "Cache-Control": "private, no-store" };
let generacionesActivas = 0;

function errorPublicidad(mensaje: string, status: number) {
  return Response.json({ mensaje }, { status, headers: sinCache });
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

export async function POST(request: Request) {
  const tipo = request.headers.get("content-type")?.split(";")[0].trim();
  const origen = request.headers.get("sec-fetch-site");
  if (tipo !== "application/json" || (origen && origen !== "same-origin")) {
    return errorPublicidad("Solicitud de generación inválida.", 415);
  }

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(18_000)]);
  const supabase = await exigirSesionAdminPromociones();
  const entrada = solicitudPublicidad.safeParse(await leerSolicitud(request, signal));
  if (signal.aborted) return errorPublicidad("La solicitud excedió el tiempo disponible.", 504);
  if (!entrada.success) return errorPublicidad("Revisa el formato, la plantilla y los textos.", 400);
  if (generacionesActivas >= 2) return errorPublicidad("Hay otras imágenes en proceso. Intenta nuevamente.", 429);

  generacionesActivas += 1;
  try {
    const { id, version: versionSolicitada, ...opciones } = entrada.data;
    const versionId = versionSolicitada.toLowerCase();
    const lectura = { supabase, signal };
    const detalle = await obtenerDetallePromocion(id, versionId, lectura);
    const version = detalle?.version;
    if (!detalle || version?.id !== versionId || !version.publicadaEn || !version.resumen || !detalle.componentes.length) {
      return errorPublicidad("No se encontró una versión publicada con precios y componentes.", 404);
    }

    const visibles = cantidadVisiblePublicidad(detalle.componentes.length, opciones);
    const fotos = await obtenerFotosComponentesPromocion(detalle.componentes.slice(0, visibles).map((linea) => linea.producto_id), lectura);
    signal.throwIfAborted();
    const png = await componerPublicidad({ ...version, resumen: version.resumen }, detalle.componentes, fotos, opciones, signal);
    signal.throwIfAborted();

    const estado = detalle.activaId === versionId ? "vigente" : detalle.activaId ? "historica" : "inactiva";
    return new Response(new Uint8Array(png), {
      headers: {
        ...sinCache,
        "Content-Type": "image/png",
        "Content-Disposition": `inline; filename="hidro-leufu-${id}-v${version.numero}-${opciones.formato}.png"`,
        "X-Content-Type-Options": "nosniff",
        "X-Estado-Promocion": estado,
      },
    });
  } catch (error) {
    if (signal.aborted) return errorPublicidad("La generación excedió el tiempo disponible. Intenta nuevamente.", 504);
    console.error("Error de composición publicitaria", error instanceof Error ? error.name : "Error");
    return errorPublicidad("No se pudo generar la imagen. Intenta nuevamente.", 500);
  } finally {
    generacionesActivas -= 1;
  }
}
