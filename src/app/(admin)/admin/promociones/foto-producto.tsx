import { CatalogImage } from "@/components/media/catalog-image";

export function FotoProducto({ ruta, portada = false }: { ruta?: string | null; portada?: boolean }) {
  return (
    <div className={`relative shrink-0 overflow-hidden bg-muted ${portada ? "h-24 w-full border-b border-border sm:h-28" : "size-11 rounded-md"}`}>
      <CatalogImage
        image={ruta ? { src: ruta, alt: "", fit: "contain" } : undefined}
        fallback="package"
        sizes={portada ? "(max-width: 640px) 45vw, 220px" : "44px"}
        className={portada ? "p-1.5" : "p-0.5"}
        fallbackIconClassName={portada ? "size-8 sm:size-9" : "size-5 sm:size-5"}
      />
    </div>
  );
}
