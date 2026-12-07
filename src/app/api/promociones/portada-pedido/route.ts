import { versionPublicaId } from "@/lib/cart-promotions";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";

export const runtime = "nodejs";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  const clave = new URL(request.url).searchParams.get("id");
  if (!versionPublicaId.safeParse(clave).success) return new Response(null, { status: 404, headers });

  try {
    const supabase = await crearClienteSupabaseServidor();
    const { data, error } = await supabase.rpc("leer_portada_pedido_cliente", { p_clave: clave }, { get: true })
      .abortSignal(request.signal);
    if (error || typeof data !== "string") return new Response(null, { status: 404, headers });

    return new Response(new Uint8Array(Buffer.from(data, "base64")), {
      headers: { ...headers, "Content-Type": "image/webp", "X-Content-Type-Options": "nosniff" },
    });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
