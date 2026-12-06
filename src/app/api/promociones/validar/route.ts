import { MAX_LINEAS_COMERCIALES, versionPublicaId } from "@/lib/cart-promotions";
import { crearClienteSupabaseCatalogo } from "@/lib/supabase/storefront";

const headers = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  const entrada = new URL(request.url).searchParams.get("ids");
  if (!entrada || entrada.length > MAX_LINEAS_COMERCIALES * 37 - 1) {
    return Response.json(null, { status: 400, headers });
  }

  const ids = entrada.split(",");
  if (new Set(ids).size !== ids.length || ids.some((id) => !versionPublicaId.safeParse(id).success)) {
    return Response.json(null, { status: 400, headers });
  }

  try {
    const { data, error } = await crearClienteSupabaseCatalogo()
      .rpc("validar_versiones_publicas_carrito", { p_ids: ids }, { get: true });
    if (!error && Array.isArray(data)) return Response.json(data, { headers });
  } catch {
    // El cliente conserva las líneas y puede volver a validar.
  }
  return Response.json(null, { status: 503, headers });
}
