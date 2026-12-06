import { uuidPromocion } from "@/lib/admin/promociones-modelo";
import { crearClienteSupabaseCatalogo } from "@/lib/supabase/storefront";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const clave = new URL(request.url).searchParams.get("id");
  const sinCache = { "Cache-Control": "no-store" };
  if (!clave || !uuidPromocion.test(clave)) return new Response(null, { status: 404, headers: sinCache });

  try {
    const { data, error } = await crearClienteSupabaseCatalogo()
      .rpc("leer_portada_publica", { p_clave: clave }, { get: true }).abortSignal(request.signal);
    if (error) return new Response(null, { status: 503, headers: sinCache });
    if (typeof data !== "string") return new Response(null, { status: 404, headers: sinCache });

    return new Response(new Uint8Array(Buffer.from(data, "base64")), {
      headers: {
        "Content-Type": "image/webp",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch {
    return new Response(null, { status: 503, headers: sinCache });
  }
}
