import { z } from "zod";

import { uuidPromocion } from "@/lib/admin/promociones-modelo";

export const formatosPublicidad = {
  cuadrado: { ancho: 1080, alto: 1080, resumen: 2, detalle: 4, nombre: "Cuadrado" },
  vertical: { ancho: 1080, alto: 1920, resumen: 4, detalle: 8, nombre: "Vertical" },
  horizontal: { ancho: 1920, alto: 1080, resumen: 3, detalle: 6, nombre: "Horizontal" },
} as const;

export const plantillasPublicidad = {
  premium: "Premium minimalista",
  comercial: "Verde comercial",
  natural: "Natural",
} as const;

export const limiteTituloPublicidad = 72;
export const limiteTextoPublicidad = 120;

export const solicitudPublicidad = z.strictObject({
  id: z.string().regex(uuidPromocion),
  version: z.string().regex(uuidPromocion),
  formato: z.enum(["cuadrado", "vertical", "horizontal"]),
  plantilla: z.enum(["premium", "comercial", "natural"]),
  composicion: z.enum(["resumen", "detalle"]),
  titulo: z.string().max(limiteTituloPublicidad),
  texto: z.string().max(limiteTextoPublicidad),
  original: z.boolean(),
  descuento: z.boolean(),
  ahorro: z.boolean(),
  descripcion: z.boolean(),
  contacto: z.boolean(),
});

export type SolicitudPublicidad = z.infer<typeof solicitudPublicidad>;
export type OpcionesPublicidad = Omit<SolicitudPublicidad, "id" | "version">;

export const opcionesIniciales: OpcionesPublicidad = {
  formato: "cuadrado", plantilla: "premium", composicion: "detalle", titulo: "", texto: "",
  original: true, descuento: true, ahorro: true, descripcion: false, contacto: false,
};

export const avisosPublicidad = {
  inactiva: "La promoción está inactiva. Esta pieza usa los precios y cantidades de la versión publicada seleccionada.",
  historica: "Esta versión ya no está vigente. La pieza usa sus precios y cantidades publicados.",
} as const;

export function rutaPublicidad(id: string, version: string) {
  return `/admin/promociones/${id}/publicidad?version=${version}`;
}
