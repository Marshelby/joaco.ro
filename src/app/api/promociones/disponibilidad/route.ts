import { getStorefrontPromotions } from "@/lib/storefront-promotions";

export async function GET() {
  const promotions = await getStorefrontPromotions();
  return Response.json(
    { disponible: Boolean(promotions?.length) },
    {
      status: promotions === null ? 503 : 200,
      headers: { "Cache-Control": "no-store" },
    },
  );
}
