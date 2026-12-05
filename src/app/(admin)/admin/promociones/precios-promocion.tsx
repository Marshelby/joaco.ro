import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { dineroPromocion, type ComponentePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";

const porcentaje = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });

export function PrecioPromocion({ resumen, editor }: { resumen: ResumenPrecio | null; editor?: ReactNode }) {
  return (
    <dl className="grid min-w-0 grid-cols-2 gap-x-3 gap-y-2 rounded-lg border border-primary/20 bg-primary/5 p-3 tabular-nums wrap-anywhere">
      <div className="col-span-2">
        <dt className="text-xs font-semibold text-primary">Precio promocional por pack</dt>
        <dd className="text-3xl leading-tight font-bold tracking-tight text-primary">{editor ?? dineroPromocion(resumen?.total_promocional_clp ?? null)}</dd>
        {resumen ? <dd className="text-xs text-muted-foreground">Original <s>{dineroPromocion(resumen.total_original_clp)}</s></dd> : null}
      </div>
      {resumen ? (
        <>
          <div>
            <dt className="text-xs text-muted-foreground">Ahorro en CLP</dt>
            <dd className="text-sm font-semibold">{dineroPromocion(resumen.ahorro_clp)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Descuento efectivo</dt>
            <dd className="text-sm font-semibold">{porcentaje.format(Number(resumen.descuento_efectivo_porcentaje))}%</dd>
          </div>
        </>
      ) : null}
    </dl>
  );
}

export function AsignacionesPromocion({ componentes }: { componentes: ComponentePromocion[] }) {
  if (!componentes.length) return null;

  return (
    <details className="group rounded-lg border border-border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-lg px-3 text-sm font-medium focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        Asignaciones por componente
        <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" />
      </summary>
      <ol className="divide-y divide-border border-t border-border">
        {componentes.map((linea) => (
          <li key={linea.posicion} className="space-y-2 px-3 py-2 text-xs wrap-anywhere">
            <p className="font-semibold">{linea.posicion}. {linea.nombre_producto_snapshot} · {linea.nombre_presentacion_snapshot}</p>
            <dl className="grid grid-cols-2 gap-2 min-[400px]:grid-cols-3">
              {[
                [linea.modo_cantidad_snapshot === "kg_fraccionable" ? "Original por kg" : "Original por presentación", linea.precio_final_unitario_original_clp],
                ["Subtotal original", linea.total_original_clp],
                ["Asignación promocional", linea.total_promocional_clp],
              ].map(([etiqueta, valor]) => (
                <div key={etiqueta} className="min-w-0">
                  <dt className="text-muted-foreground">{etiqueta}</dt>
                  <dd className="font-semibold tabular-nums">{dineroPromocion(valor)}</dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ol>
    </details>
  );
}
