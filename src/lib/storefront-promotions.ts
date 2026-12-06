import "server-only";

import { unstable_rethrow } from "next/navigation";
import { cache } from "react";

import { crearClienteSupabaseCatalogo } from "@/lib/supabase/storefront";

type PromotionComponent = {
  nombre: string;
  presentacion: string;
  cantidad: number;
  contenido_presentacion: number;
  unidad: string;
  modo_cantidad: "kg_fraccionable" | "presentacion_cerrada" | "unidad";
  imagen: string | null;
  precio_original_unitario_clp: string;
  total_original_clp: string;
  total_promocional_clp: string;
  ahorro_clp: string;
};

export type StorefrontPromotion = {
  portada_publica?: string | null;
  nombre: string;
  descripcion: string | null;
  total_original_clp: string;
  total_promocional_clp: string;
  ahorro_clp: string;
  componentes: PromotionComponent[];
};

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
