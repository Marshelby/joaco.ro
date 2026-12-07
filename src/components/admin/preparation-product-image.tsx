import { CatalogImage } from "@/components/media/catalog-image";

export function PreparationProductImage({ src }: { src: string | null }) {
  const ruta = src?.trim();
  return (
    <div className="relative size-10 shrink-0 overflow-hidden rounded-lg border border-border bg-muted/40 sm:size-11">
      <CatalogImage
        image={ruta ? { src: ruta, alt: "", fit: "contain" } : undefined}
        fallback="package"
        sizes="(min-width: 640px) 44px, 40px"
        fallbackIconClassName="size-4 opacity-60 sm:size-4"
      />
    </div>
  );
}
