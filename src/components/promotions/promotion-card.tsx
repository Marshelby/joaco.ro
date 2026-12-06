import { ChevronDown, ShoppingCart } from "lucide-react";
import { useId } from "react";

import { PromotionCover } from "@/components/promotions/promotion-cover";
import { PromotionPhoto } from "@/components/promotions/promotion-photo";
import { formatCLP } from "@/lib/formatters";
import type { StorefrontPromotion } from "@/lib/storefront-promotions";
import { cn } from "@/lib/utils";

const number = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 });
const money = (value: string) => formatCLP(BigInt(value));

type Component = StorefrontPromotion["componentes"][number];

function describeComponent({ nombre, presentacion, cantidad, contenido_presentacion, unidad, modo_cantidad }: Component) {
  const isWeight = unidad.trim().toUpperCase() === "KG";

  // Como en la publicidad de Fase 08, los formatos cerrados se cuentan por presentación.
  if (modo_cantidad === "presentacion_cerrada") {
    return { name: nombre, quantity: `${number.format(cantidad)} × ${presentacion}` };
  }

  if (modo_cantidad === "kg_fraccionable" || (modo_cantidad === "unidad" && isWeight)) {
    const weight = modo_cantidad === "kg_fraccionable" ? cantidad : cantidad * contenido_presentacion;
    const suffix = nombre.match(/\s+(\d+(?:[.,]\d+)?)\s*(?:kg|kilos?)$/iu);
    const name = suffix && Number(suffix[1].replace(",", ".")) === contenido_presentacion
      ? nombre.slice(0, -suffix[0].length)
      : nombre;

    return { name, quantity: `${number.format(weight)} kg` };
  }

  return { name: nombre, quantity: `${number.format(cantidad)} ${cantidad === 1 ? "unidad" : "unidades"}` };
}

export function PromotionCard({ promotion, featured = false }: { promotion: StorefrontPromotion; featured?: boolean }) {
  const titleId = useId();
  const cartNoteId = useId();
  const components = promotion.componentes;
  const photos = components.slice(0, 4);
  const additionalCount = components.length - photos.length;
  const Heading = featured ? "h3" : "h2";

  const gallery = (
    <div className={cn(
      "relative grid h-52 gap-1.5 bg-linear-to-br from-[#f0f5e9] to-[#fcf3dc] p-3 sm:h-64 sm:p-4",
      featured && "md:h-auto md:min-h-96 md:max-h-[30rem]",
      photos.length === 2 && "grid-cols-2",
      photos.length === 3 && "grid-cols-3",
      photos.length >= 4 && "grid-cols-2 grid-rows-2",
    )}>
      {photos.map((component, position) => (
        <div key={position} className="relative min-h-0 min-w-0 overflow-hidden rounded-xl bg-white">
          <PromotionPhoto
            src={component.imagen}
            sizes={photos.length === 1
              ? "(min-width: 768px) 50vw, 100vw"
              : photos.length === 3
                ? "(min-width: 768px) 17vw, 33vw"
                : "(min-width: 768px) 25vw, 50vw"}
          />
        </div>
      ))}
      {additionalCount > 0 && (
        <span aria-hidden="true" className="pointer-events-none absolute right-5 bottom-5 rounded-full bg-primary px-3 py-1 text-sm font-semibold text-primary-foreground shadow-sm">
          +{additionalCount}
        </span>
      )}
    </div>
  );

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "grid h-full min-w-0 overflow-hidden rounded-2xl border border-[#b28c4f] bg-linear-to-b from-[#fffdf6] to-[#fbf3e2] shadow-[0_5px_16px_#76501b26]",
        featured && "md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]",
      )}
    >
      {promotion.portada_publica
        ? <PromotionCover key={promotion.portada_publica} id={promotion.portada_publica} fallback={gallery} />
        : gallery}

      <div className={cn(
        "flex min-w-0 flex-col gap-3 border-t border-[#c8a86b] p-3 sm:gap-4 sm:p-6",
        featured && "md:border-t-0 md:border-l",
      )}>
        <div className="space-y-2">
          <Heading id={titleId} className={cn("text-2xl leading-tight font-semibold tracking-tight text-primary wrap-anywhere", featured && "lg:text-4xl")}>
            {promotion.nombre}
          </Heading>
          {promotion.descripcion && (
            <p className="text-sm leading-6 whitespace-pre-line text-muted-foreground wrap-anywhere">{promotion.descripcion}</p>
          )}
        </div>

        <dl className="mt-auto flex flex-wrap items-end justify-between gap-x-4 gap-y-2 rounded-xl border border-[#b89655] bg-linear-to-br from-[#fffdf6] to-[#f1e0bd] px-3 py-3 shadow-[inset_0_1px_0_#ffffff] sm:px-4">
          <div className="min-w-0">
            <dt className="sr-only">Precio original</dt>
            <dd className="text-sm text-muted-foreground wrap-anywhere"><s>{money(promotion.total_original_clp)}</s></dd>
            <dt className="sr-only">Precio promocional</dt>
            <dd className="text-3xl leading-tight font-bold tracking-tight text-primary tabular-nums wrap-anywhere">
              {money(promotion.total_promocional_clp)}
            </dd>
          </div>
          <div className="flex min-w-0 flex-wrap gap-x-1 rounded-lg border border-[#a78043] bg-linear-to-b from-[#f8ebcc] to-[#e8ce99] px-2.5 py-1 text-sm font-semibold text-[#503614] shadow-[0_2px_5px_#76501b24]">
            <dt>Ahorro</dt>
            <dd className="min-w-0 wrap-anywhere">{money(promotion.ahorro_clp)}</dd>
          </div>
        </dl>

        <details className="group rounded-xl border border-[#c8a86b] bg-[#fffdf7]">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden">
            <span>Productos incluidos ({components.length})</span>
            <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
          </summary>
          <ul className="divide-y divide-[#e0cda6] border-t border-[#e0cda6] px-3">
            {components.map((component, position) => {
              const { name, quantity } = describeComponent(component);
              return (
                <li key={position} className="flex items-center gap-3 py-2.5">
                  <div className="relative size-11 shrink-0 overflow-hidden rounded-md bg-white">
                    <PromotionPhoto src={component.imagen} sizes="44px" />
                  </div>
                  <div className="min-w-0 text-sm leading-5 wrap-anywhere">
                    <p className="font-medium text-foreground">{name}</p>
                    <p className="text-muted-foreground">{quantity}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </details>

        <div className="space-y-1.5">
          <button
            type="button"
            disabled
            aria-describedby={cartNoteId}
            className="flex min-h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl bg-primary/85 px-3 py-2 text-center text-sm font-semibold text-primary-foreground"
          >
            <ShoppingCart aria-hidden="true" className="size-4 shrink-0" />
            Agregar al carrito
          </button>
          <p id={cartNoteId} className="text-center text-sm text-muted-foreground">Disponible próximamente</p>
        </div>
      </div>
    </article>
  );
}
