"use server";

import { revalidatePath } from "next/cache";

import { ROUTES } from "@/config/routes";
import { exigirSesionAdminPromociones } from "@/lib/admin/promociones";
import { uuidPromocion, type DatosPromocion, type DestinoEdicion, type VistaPrevia } from "@/lib/admin/promociones-modelo";

type Resultado = { tipo: "error" | "exito"; mensaje: string } | null;

function explicarError(error: { message: string; code: string }) {
  const [clave, posicion] = error.message.split(" en posición ");
  switch (clave) {
    case "PROMOCION_DATOS_INVALIDOS": return "Indica un nombre de hasta 120 caracteres y una descripción de hasta 2.000.";
    case "PROMOCION_COMPONENTES_INVALIDOS": return "Agrega entre 1 y 50 presentaciones.";
    case "PROMOCION_PRESENTACION_NO_DISPONIBLE": return `El componente ${posicion} ya no está disponible. Retíralo o vuelve a cargar el catálogo.`;
    case "PROMOCION_PRESENTACION_INVALIDA":
    case "PROMOCION_PRECIO_CATALOGO_INVALIDO": return `Revisa la presentación y los datos de catálogo del componente ${posicion}.`;
    case "PROMOCION_CANTIDAD_INVALIDA": return `Revisa la cantidad del componente ${posicion}. Usa milésimas para kg fraccionables y enteros para las demás presentaciones.`;
    case "PROMOCION_VALOR_INVALIDO":
    case "PROMOCION_PRECIO_CONFIGURADO_INVALIDO":
    case "PROMOCION_PORCENTAJE_INVALIDO": return "Indica un porcentaje mayor que 0 y menor que 100, o un precio final entero en pesos.";
    case "PROMOCION_PRECIO_DEBE_SER_MENOR_AL_ORIGINAL_Y_MAYOR_A_CERO": return "El precio del pack debe ser mayor que cero y menor que el subtotal original con los precios vigentes.";
    case "PROMOCION_TOTAL_ORIGINAL_FUERA_DE_RANGO": return "El subtotal del pack supera el límite admitido. Reduce las cantidades.";
    case "PROMOCION_REVISION_CAMBIO": return "La promoción cambió en otra sesión. Vuelve a abrirla para continuar desde la última versión y estado.";
    case "PROMOCION_CATALOGO_CAMBIO": return "Una presentación cambió en el catálogo. Vuelve a cotizar y revisa la composición.";
    case "PROMOCION_SOLICITUD_REUTILIZADA":
    case "PROMOCION_CONFIRMACION_INVALIDA": return "La confirmación ya no es válida. Vuelve a abrir el formulario.";
  }
  if (error.code === "42501") return "Esta operación requiere permisos de administración.";
  if (["55P03", "40P01", "40001"].includes(error.code)) return "Hay otra operación en curso. Intenta nuevamente.";
  console.error("Error de promociones", error.code);
  return "No se pudo completar la operación. Intenta nuevamente.";
}

function parametrosEdicion(destino: DestinoEdicion | null) {
  return { p_promocion: destino?.id ?? null, p_revision: destino?.revision ?? null };
}

export async function cotizarPromocion(datos: DatosPromocion, destino: DestinoEdicion | null) {
  const supabase = await exigirSesionAdminPromociones();
  const { data, error } = await supabase.rpc("cotizar_promocion_admin", {
    p_datos: datos,
    ...parametrosEdicion(destino),
  });
  if (error) return { tipo: "error" as const, mensaje: explicarError(error) };
  return { tipo: "cotizacion" as const, vista: data as VistaPrevia };
}

export async function publicarPromocion(
  datos: DatosPromocion, destino: DestinoEdicion | null, solicitud: string, firma: string,
) {
  const supabase = await exigirSesionAdminPromociones();
  if (!uuidPromocion.test(solicitud) || !/^[0-9a-f]{64}$/.test(firma)) {
    return { tipo: "error" as const, mensaje: "Vuelve a cotizar antes de publicar." };
  }

  const { data, error, status } = await supabase.rpc("publicar_promocion_admin", {
    p_datos: datos,
    ...parametrosEdicion(destino),
    p_solicitud: solicitud,
    p_firma: firma,
  });
  if (error) {
    if (!error.code || error.code.startsWith("08") || error.code.startsWith("PGRST0") || [502, 503, 504].includes(status)) {
      return { tipo: "incierto" as const };
    }
    return { tipo: "error" as const, mensaje: explicarError(error) };
  }

  const resultado = data as VistaPrevia | { id: string; versionId: string };
  if ("cotizacion" in resultado) return { tipo: "cotizacion" as const, vista: resultado };
  revalidatePath(ROUTES.adminPromotions);
  revalidatePath(ROUTES.adminPromotionDetail(resultado.id));
  return { tipo: "exito" as const, ...resultado };
}

export async function cambiarEstadoPromocion(
  promocionId: string,
  versionId: string,
  revision: string,
  activar: boolean,
  _anterior: Resultado,
): Promise<Resultado> {
  const supabase = await exigirSesionAdminPromociones();
  if (
    !uuidPromocion.test(promocionId) || !uuidPromocion.test(versionId) ||
    typeof revision !== "string" || !/^\d{1,19}$/.test(revision) ||
    typeof activar !== "boolean"
  ) {
    return { tipo: "error", mensaje: "La promoción o la versión indicada no es válida." };
  }
  const { error } = await supabase.rpc("cambiar_estado_promocion_admin", {
    p_promocion: promocionId, p_revision: revision, p_version: versionId, p_activar: activar,
  });
  revalidatePath(ROUTES.adminPromotions);
  revalidatePath(ROUTES.adminPromotionDetail(promocionId));
  if (error) return { tipo: "error", mensaje: explicarError(error) };
  return { tipo: "exito", mensaje: activar ? "Promoción activada." : "Promoción desactivada." };
}
