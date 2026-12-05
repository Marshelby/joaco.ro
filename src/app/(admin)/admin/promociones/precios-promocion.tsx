import { dineroPromocion, importesPromocion, type ComponentePromocion, type ResumenPrecio } from "@/lib/admin/promociones-modelo";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";

export function PreciosPromocion({ componentes, resumen }: {
  componentes: ComponentePromocion[];
  resumen: ResumenPrecio | null;
}) {
  return (
    <div className="space-y-4">
      {componentes.length ? (
        <ol className="divide-y divide-border rounded-lg border border-border">
          {componentes.map((linea) => (
            <li key={linea.posicion} className="space-y-2 p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-medium">{linea.nombre_producto_snapshot}</p>
                  <p className="text-xs text-muted-foreground">{linea.nombre_presentacion_snapshot}</p>
                </div>
                <p className="font-medium">{formatearCantidadPreparacionEntrega(Number(linea.cantidad), linea.nombre_presentacion_snapshot, linea.unidad_snapshot, linea.modo_cantidad_snapshot)}</p>
              </div>
              <dl className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                {[
                  [(linea.modo_cantidad_snapshot === "kg_fraccionable" ? "Precio original por kg" : "Precio original por presentación"), linea.precio_final_unitario_original_clp],
                  ["Subtotal original", linea.total_original_clp],
                  ["Asignación promocional", linea.total_promocional_clp],
                ].map(([etiqueta, valor]) => (
                  <div key={etiqueta} className="min-w-0 wrap-anywhere">
                    <dt className="text-muted-foreground">{etiqueta}</dt>
                    <dd className="font-semibold tabular-nums">{dineroPromocion(valor)}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
      ) : <p className="text-sm text-muted-foreground">Sin componentes registrados.</p>}
      <dl className="grid grid-cols-2 gap-2">
        {importesPromocion(resumen).map(({ etiqueta, valor, destacado }) => (
          <div key={etiqueta} className={`min-w-0 rounded-lg border border-border p-3 wrap-anywhere ${destacado ? "bg-primary/10" : "bg-muted/40"}`}>
            <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
            <dd className="font-semibold tabular-nums">{valor}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
