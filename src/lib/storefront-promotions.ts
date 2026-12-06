import "server-only";

import { unstable_rethrow } from "next/navigation";
import { cache } from "react";

import { crearClienteSupabaseCatalogo } from "@/lib/supabase/storefront";

import type { VersionPromocional } from "@/lib/cart-promotions";

export type StorefrontPromotion = Omit<VersionPromocional, "version_publica_id"> & { version_publica_id?: string };

// null distingue un fallo de lectura de una consulta correcta sin ofertas.
export const getStorefrontPromotions = cache(async (): Promise<StorefrontPromotion[] | null> => {
  try {
    const { data, error } = await crearClienteSupabaseCatalogo().rpc("listar_promociones_publicas", {}, { get: true });
    if (error || !Array.isArray(data)) {
      console.error("[storefront] Falló la lectura de promociones", { code: error?.code });
      return null;
    }
    return data as StorefrontPromotion[];
  } catch (error) {
    unstable_rethrow(error);
    console.error("[storefront] Falló la lectura de promociones", { type: error instanceof Error ? error.name : "UnknownError" });
    return null;
  }
});
