import { exigirSesionAdminPromociones, obtenerDetallePromocion, obtenerFotosComponentesPromocion } from "@/lib/admin/promociones";
import { uuidPromocion } from "@/lib/admin/promociones-modelo";
import { cargarFondoPortada, componerPortada } from "@/lib/admin/publicidad-promociones/motor-portadas";
import { ErrorPublicidad } from "@/lib/admin/publicidad-promociones/plantillas";
import { esPlantillaPortada } from "@/lib/admin/publicidad-promociones/portadas";

export const runtime = "nodejs";
export const maxDuration = 35;

const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
let generaciones = 0;

function fallo(mensaje: string, status: number) {
  return Response.json({ mensaje }, { status, headers });
}

export async function GET(request: Request) {
  const plantilla = new URL(request.url).searchParams.get("plantilla");
  if (!esPlantillaPortada(plantilla)) return fallo("Plantilla inválida.", 400);
  const supabase = await exigirSesionAdminPromociones();
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(8000)]);
  try {
    const { fondo, dimensiones } = await cargarFondoPortada(supabase, plantilla, signal);
    const miniatura = await fondo.resize(320, 180).timeout({ seconds: 3 }).webp().toBuffer();
    return new Response(new Uint8Array(miniatura), {
      headers: { ...headers, "Content-Type": "image/webp", "X-Dimensiones-Plantilla": dimensiones.replace(" × ", "x") },
    });
  } catch {
    return fallo("No se pudo cargar la miniatura privada.", 422);
  }
}

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") === "cross-site") {
    return fallo("Origen inválido.", 403);
  }

  // Los parámetros son pequeños y el cuerpo permanece vacío.
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  const version = params.get("version");
  const plantilla = params.get("plantilla");
  const guardar = params.get("guardar") === "1";
  if (!id || !version || !uuidPromocion.test(id) || !uuidPromocion.test(version) || !esPlantillaPortada(plantilla)) {
    return fallo("Promoción, versión o plantilla inválida.", 400);
  }

  const supabase = await exigirSesionAdminPromociones();
  if (generaciones >= 2) return fallo("Hay portadas en proceso. Intenta nuevamente.", 429);
  generaciones += 1;
  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(28000)]);
  try {
    const lectura = { supabase, signal };
    const detalle = await obtenerDetallePromocion(id, version, lectura);
    if (detalle?.activaId !== version || detalle.version?.id !== version ||
        !detalle.version.publicadaEn || !detalle.version.resumen) {
      return fallo("La versión vigente cambió. Recarga el detalle de la promoción.", 409);
    }

    const [{ fondo, dimensiones }, fotos] = await Promise.all([
      cargarFondoPortada(supabase, plantilla, signal),
      obtenerFotosComponentesPromocion(detalle.componentes.map(({ producto_id }) => producto_id),
        { ...lectura, exigirLectura: true }),
    ]);
    const webp = await componerPortada(fondo, detalle.componentes, detalle.version.resumen, fotos, signal);
    if (guardar) {
      const { data, error } = await supabase.rpc("establecer_portada_promocion", {
        p_promocion: id, p_version: version, p_plantilla: plantilla,
        p_webp: webp.toString("base64"),
      }).abortSignal(signal);
      if (error) return fallo("No se pudo guardar la portada pública.", 503);
      if (data !== true) return fallo("La versión vigente cambió. Recarga el detalle de la promoción.", 409);
    }
    return new Response(new Uint8Array(webp), {
      headers: { ...headers, "Content-Type": "image/webp", "X-Dimensiones-Plantilla": dimensiones.replace(" × ", "x") },
    });
  } catch (error) {
    if (signal.aborted) return fallo("La generación excedió el tiempo disponible.", 504);
    if (error instanceof ErrorPublicidad) return fallo(error.message, error.status);
    return fallo("No se pudo componer la portada pública.", 500);
  } finally {
    generaciones -= 1;
  }
}
