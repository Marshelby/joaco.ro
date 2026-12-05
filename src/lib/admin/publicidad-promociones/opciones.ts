import { z } from "zod";

import { uuidPromocion } from "@/lib/admin/promociones-modelo";

export const dimensionesPublicidad = { ancho: 1080, alto: 1440 } as const;
export const plantillasPublicidad = [
  { id: "superpack", nombre: "Súper Pack Clásico" },
  { id: "superpack2", nombre: "Súper Pack Frutos Rojos" },
  { id: "superpack3", nombre: "Súper Pack Huerta" },
  { id: "superpack4", nombre: "Súper Pack Campestre" },
] as const;
export const idPlantillaPublicidad = z.enum(plantillasPublicidad.map(({ id }) => id));
export type IdPlantilla = z.infer<typeof idPlantillaPublicidad>;

export const solicitudPublicidad = z.strictObject({
  id: z.string().regex(uuidPromocion),
  version: z.string().regex(uuidPromocion),
  plantilla: idPlantillaPublicidad,
  pagina: z.number().int().min(1).max(50),
});

export const avisosPublicidad = {
  inactiva: "La promoción está inactiva. La pieza usa los precios y cantidades de la versión publicada seleccionada.",
  historica: "Esta versión ya no está vigente. La pieza usa sus precios y cantidades publicados.",
} as const;

export function rutaPublicidad(id: string, version: string) {
  return `/admin/promociones/${id}/publicidad?version=${version}`;
}
