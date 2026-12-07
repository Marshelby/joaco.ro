import { CatalogImage } from "@/components/media/catalog-image";

export function OrderProductImage({ src }: { src: string | null | undefined }) {
  return (
    <div className="relative size-11 shrink-0 overflow-hidden rounded-lg border border-border bg-card sm:size-12">
      <CatalogImage
        image={src ? { src, alt: "", fit: "contain" } : undefined}
        fallback="package"
        sizes="(min-width: 640px) 48px, 44px"
        fallbackIconClassName="size-5"
      />
    </div>
  );
}
