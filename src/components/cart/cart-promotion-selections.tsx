"use client";

import { ChevronDown, LoaderCircle, Minus, Plus, Trash2 } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useCart } from "@/components/cart/cart-provider";
import { promotionResultMessage, usePromotionIncrease } from "@/components/cart/use-promotion-increase";
import { PromotionCover } from "@/components/promotions/promotion-cover";
import { PromotionPhoto } from "@/components/promotions/promotion-photo";
import { Button } from "@/components/ui/button";
import { promotionCartEnabled } from "@/config/promotion-checkout";
import { calcularPromocion, mensajesPromocion, type LineaPromocional } from "@/lib/cart-promotions";
import { formatCLP } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const quantityFormat = new Intl.NumberFormat("es-CL");
const thousand = BigInt(1000);

function formatThousandths(amount: bigint) {
  const fraction = (amount % thousand).toString().padStart(3, "0").replace(/0+$/, "");
  return quantityFormat.format(amount / thousand) + (fraction ? `,${fraction}` : "");
}

function PromotionCartCard({ line, compact }: { line: LineaPromocional; compact: boolean }) {
  const { version, unidades } = line;
  const id = version.version_publica_id;
  const titleId = useId();
  const { estadosPromociones, disminuirPromocion, eliminarPromocion, obtenerComponentesPromocion } = useCart();
  const { increase, busy, disabled, result } = usePromotionIncrease(id, true);
  const components = obtenerComponentesPromocion(id);
  const state = estadosPromociones.get(id) ?? "pendiente";
  const { subtotal, ahorro } = calcularPromocion(line);
  const photos = components.slice(0, compact ? 2 : 4);
  const fallback = (
    <div className="flex aspect-video min-w-0 gap-1 bg-[#f7ecd3] p-1">
      {photos.map((component, index) => (
        <div key={index} className="relative min-w-0 flex-1 overflow-hidden rounded-md bg-white">
          <PromotionPhoto src={component.imagen} sizes={compact ? "144px" : "240px"} />
        </div>
      ))}
    </div>
  );
  const actionMessage = busy ? "Validando un pack adicional…" : result && result !== "vigente" ? promotionResultMessage(result) : "";

  return (
    <article aria-labelledby={titleId} className={cn(
      "min-w-0 rounded-2xl border border-[#b28c4f] bg-linear-to-br from-[#fffdf6] to-[#fbf0db] shadow-sm",
      compact ? "p-3" : "p-3 sm:p-5",
    )}>
      <div className={cn("grid min-w-0 gap-3", !compact && "sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-5")}>
        <div className={cn("min-w-0 self-start overflow-hidden rounded-xl border border-[#d6bd88]", compact && "w-full max-w-48")}>
          {version.portada_publica
            ? <PromotionCover key={version.portada_publica} id={version.portada_publica} fallback={fallback} />
            : fallback}
        </div>
        <div className="min-w-0 space-y-3">
          <div>
            <p className="text-xs font-semibold text-[#684719]">Promoción</p>
            <h2 id={titleId} className={cn("font-semibold leading-tight text-primary wrap-anywhere", compact ? "text-lg" : "text-xl")}>{version.nombre}</h2>
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm wrap-anywhere">
            <div><dt className="text-[#574a38]">Original por pack</dt><dd><s>{formatCLP(BigInt(version.total_original_clp))}</s></dd></div>
            <div><dt className="text-[#574a38]">Precio por pack</dt><dd className="font-bold text-primary">{formatCLP(BigInt(version.total_promocional_clp))}</dd></div>
            <div className="border-t border-[#d6bd88] pt-2"><dt className="text-[#574a38]">Subtotal promoción</dt><dd className="text-lg font-bold text-primary">{formatCLP(subtotal)}</dd></div>
            <div className="border-t border-[#d6bd88] pt-2"><dt className="text-[#574a38]">Ahorro acumulado</dt><dd className="font-semibold text-[#684719]">{formatCLP(ahorro)}</dd></div>
          </dl>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 max-w-full items-center rounded-lg border border-[#d6bd88] bg-[#fffdf7]">
              <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0"
                aria-label={`Reducir un pack de ${version.nombre}`} onClick={() => disminuirPromocion(id)}>
                <Minus aria-hidden="true" />
              </Button>
              <span aria-live="polite" className="px-1 text-center text-sm font-semibold wrap-anywhere">{quantityFormat.format(unidades)} {unidades === 1 ? "pack" : "packs"}</span>
              {promotionCartEnabled ? (
                <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0"
                  disabled={disabled} aria-disabled={busy || undefined} aria-busy={busy}
                  aria-label={`Aumentar un pack de ${version.nombre}`} onClick={() => void increase()}>
                  {busy ? <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" /> : <Plus aria-hidden="true" />}
                </Button>
              ) : null}
            </div>
            <Button type="button" variant="ghost" size="icon" className="size-11 shrink-0 text-destructive"
              aria-label={`Eliminar promoción ${version.nombre}`} onClick={() => eliminarPromocion(id)}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          <p role="status" className={cn(
            "rounded-lg border px-3 py-2 text-sm leading-5 wrap-anywhere",
            state === "vigente" ? "border-[#b8caae] bg-[#f3f8ed] text-[#254921]"
              : state === "pendiente" || state === "red_temporal" ? "border-[#d6bd88] bg-[#fff9e8] text-[#684719]"
              : "border-[#d7a099] bg-[#fff3ee] text-[#802a20]",
          )}>{mensajesPromocion[state]}</p>
          <p role="status" className="text-sm text-[#684719] wrap-anywhere">{actionMessage}</p>
        </div>
      </div>

      <details className="group mt-3 rounded-xl border border-[#c8a86b] bg-[#fffdf7]">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
          Productos incluidos
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 group-open:rotate-180 motion-safe:transition-transform" />
        </summary>
        <ul className="divide-y divide-[#e0cda6] border-t border-[#e0cda6] px-3">
          {components.map((component, index) => {
            const amount = component.cantidadTotalMilesimas;
            const unit = component.modo_cantidad === "kg_fraccionable" ? "kg"
              : component.modo_cantidad === "presentacion_cerrada" ? (amount === thousand ? "presentación" : "presentaciones")
              : amount === thousand ? "unidad" : "unidades";
            return (
              <li key={index} className="flex min-w-0 items-center gap-3 py-2.5">
                <div className="relative size-11 shrink-0 overflow-hidden rounded-md bg-white">
                  <PromotionPhoto src={component.imagen} sizes="44px" />
                </div>
                <div className="min-w-0 text-sm leading-5 wrap-anywhere">
                  <p className="font-medium">{component.nombre}</p>
                  <p className="text-[#574a38]">{component.presentacion}</p>
                  <p className="font-semibold text-primary">{amount === null ? "Cantidad por validar" : `${formatThousandths(amount)} ${unit}`}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </details>
    </article>
  );
}

export function CartPromotionSelections({ compact = false }: { compact?: boolean }) {
  const { promociones, validarPromociones } = useCart();
  const validating = useRef(false);
  const [busy, setBusy] = useState(false);
  if (!promociones.length) return null;

  async function revalidate() {
    if (validating.current) return;
    validating.current = true;
    setBusy(true);
    try {
      await validarPromociones();
    } finally {
      validating.current = false;
      setBusy(false);
    }
  }

  return (
    <section aria-label="Promociones en tu carrito" className={cn("min-w-0 space-y-3", compact ? "p-3" : "p-3 sm:p-4")}>
      <ul className="space-y-3">
        {promociones.map((line) => (
          <li key={line.version.version_publica_id}><PromotionCartCard line={line} compact={compact} /></li>
        ))}
      </ul>
      <Button type="button" variant="outline" className="min-h-11 max-w-full whitespace-normal"
        aria-disabled={busy || undefined} aria-busy={busy} onClick={() => void revalidate()}>
        {busy ? "Validando promociones…" : "Volver a validar promociones"}
      </Button>
    </section>
  );
}
