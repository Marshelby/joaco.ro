import type { ReactNode } from "react";
import { bloqueJornada, importeJornada, tonoJornada } from "@/components/admin/jornada-colores";
import { leerComprasDia } from "@/lib/admin/compras-dia";

const clp = (n: number) => new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
const cantidad = (n: number) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: 3 }).format(n);

function indicadorUtilidad(monto: ReactNode, parcial = false, color = "text-muted-foreground") {
  return <div className="col-span-2 min-w-0 rounded-lg bg-muted/40 px-3 py-2 sm:col-span-1">
    <dt className="text-xs text-muted-foreground">Utilidad estimada</dt>
    <dd className={`mt-1 break-words text-lg font-semibold tabular-nums ${color}`}>{monto}</dd>
    {parcial && <dd className="mt-1 text-[11px] text-amber-800 dark:text-amber-200">Parcial · faltan entregas verificables o costos</dd>}
  </div>;
}

export async function DayProfitSummary({ fecha }: { fecha: string }) {
  return (await obtenerPresentacionUtilidadDia(fecha)).detalle;
}

export async function DayCostSummary({ fecha }: { fecha: string }) {
  return (await obtenerPresentacionUtilidadDia(fecha)).costos;
}

// Los resúmenes comparten la lectura de compras y conciliación de la jornada.
export async function obtenerPresentacionUtilidadDia(fecha: string) {
  const noDisponible = (mensaje: string) => {
    const aviso = <p role="status" className={`${bloqueJornada} text-sm ${tonoJornada.informativo}`}>{mensaje}</p>;
    return { indicador: indicadorUtilidad("No disponible"), detalle: aviso, costos: aviso };
  };
  const datos = await leerComprasDia(fecha, true);
  if (!datos || datos.productos.some(p => p.cantidad_entregada === undefined)) {
    return noDisponible("Utilidad y conciliación no disponibles. Revisa el lector de compras y el SQL de la Fase 09.8.2.");
  }
  const filas = datos.productos.map(p => {
    const cubierta = p.precio === null ? 0 : p.asignada ?? 0;
    const entregada = p.cantidad_entregada ?? null;
    const venta = p.venta_reconocida ?? null;
    const desgloseCompleto = p.sin_desglose === 0 && entregada !== null && venta !== null;
    const costo = p.pendiente_reprogramacion || !desgloseCompleto ? null : entregada === 0 ? 0
      : p.precio !== null && entregada <= cubierta ? p.precio * entregada : null;
    const utilidad = costo === null || venta === null ? null : venta - costo;
    const pendiente = Boolean(p.pendiente_reprogramacion || p.sin_desglose || (entregada !== null && costo === null));
    return { p, cubierta, entregada, venta, costo, utilidad, pendiente, ingreso: utilidad !== null ? venta : null };
  });
  const suma = (campo: "venta" | "ingreso" | "costo" | "utilidad") => filas.reduce((s, f) => s + (f[campo] ?? 0), 0);
  const pendientes = filas.filter(f => f.pendiente).length;
  const incompleta = pendientes > 0;
  const ventaParcial = filas.some(f => Boolean(f.p.sin_desglose));
  const seguros = (["venta", "ingreso", "costo", "utilidad"] as const).every(k => Number.isFinite(suma(k)) && Math.abs(suma(k)) <= Number.MAX_SAFE_INTEGER);
  if (!seguros) return noDisponible("Importes fuera del rango seguro. Utilidad no disponible.");
  const gasto = filas.reduce((total, { p }) => total + (p.costo_total ?? 0), 0);
  const costoReconocido = filas.some(f => f.costo !== null) ? clp(suma("costo")) : incompleta ? "Pendiente" : "—";
  const costos = <div className="space-y-2">
    <dl className="grid gap-2 rounded-lg border p-2 tabular-nums sm:grid-cols-3">
      <div><dt>Gasto de adquisición registrado</dt><dd className="font-semibold">{gasto <= Number.MAX_SAFE_INTEGER ? clp(gasto) : "No disponible"}</dd></div>
      <div><dt>Costo de venta reconocido para utilidad{incompleta && " · subtotal"}</dt><dd className="font-semibold">{costoReconocido}</dd></div>
      <div><dt>Costo pendiente de conciliación</dt><dd className="font-semibold">{pendientes ? `${pendientes} · filas por presentación` : "Sin pendientes detectados"}</dd></div>
    </dl>
    {filas.some(({ p }) => p.pendiente_reprogramacion) && <p className="text-[11px] text-muted-foreground">
      Una presentación pendiente por reprogramación queda excluida por completo del cálculo de utilidad y margen, incluso si también se entregó en otros pedidos o hubo compras adicionales en destino. Sus ventas verificadas siguen visibles y las compras permanecen registradas en su jornada de adquisición.
    </p>}
  </div>;
  const margen = (u: number | null, venta: number) => u === null || venta === 0 ? "—" : `${(100 * u / venta).toFixed(1)} %`;
  const colorUtilidad = (valor: number | null) => valor === null ? tonoJornada.pendiente : valor < 0 ? tonoJornada.incidencia : valor > 0 ? tonoJornada.completado : tonoJornada.informativo;
  const utilidadTotal = filas.some(f => f.utilidad !== null) ? suma("utilidad") : null;
  const reprogramaciones = datos.reprogramaciones_pendientes ?? [];
  const detalle = <section className="min-w-0 space-y-3 text-xs" aria-label="Utilidad del día">
    {costos}
    {reprogramaciones.length > 0 && <details className="rounded-lg border p-2">
      <summary className="cursor-pointer font-semibold">Pedidos reprogramados con costo pendiente</summary>
      <ul className="mt-2 space-y-1">
        {reprogramaciones.map(r => <li key={r.id}>
          Pedido {r.pedido} · {r.movimientos.map(m => `${m.origen ?? "Origen sin verificar"} → ${m.destino ?? "Destino sin verificar"}`).join(" · ")}
          {" · Entrega definitiva: "}{r.entrega ?? "Jornada sin verificar"}
        </li>)}
      </ul>
    </details>}
    <div role="region" aria-label="Detalle de utilidad por producto" tabIndex={0} className="overflow-x-auto rounded-lg border focus-visible:outline-2 focus-visible:outline-ring">
      <table className="w-full min-w-[640px] text-left tabular-nums">
        <thead className="bg-muted/50 text-muted-foreground">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Producto</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Cobertura de compras de la jornada</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Cantidad entregada</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Venta reconocida</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Costo de venta</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Utilidad</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {filas.map(f => {
            const unidad = f.p.modo === "kg_fraccionable" ? "kg" : f.p.modo === "presentacion_cerrada" ? `presentación (${f.p.presentacion ?? f.p.unidad})` : f.p.modo === "unidad" ? "unidad" : f.p.unidad;
            const faltan = Math.max(0, Math.round((f.p.requerida - f.cubierta) * 1000) / 1000);
            return <tr key={f.p.clave}>
              <th scope="row" className="px-3 py-2 align-top font-medium">
                {f.p.producto}
                <span className="block font-normal text-muted-foreground">{f.p.presentacion ?? f.p.unidad}</span>
              </th>
              <td className="px-3 py-2 text-right align-top">
                <span className={`${importeJornada} ${tonoJornada.completado}`}>{cantidad(f.cubierta)} {unidad}</span>
                {faltan > 0 && <span className="mt-1 block text-[11px] font-normal"><span className={`${importeJornada} ${tonoJornada.pendiente}`}>Pendiente: {cantidad(faltan)} {unidad}</span></span>}
                {f.p.requiere_ajuste && <span className="mt-1 block text-[11px] font-normal"><span className={`${importeJornada} ${tonoJornada.pendiente}`}>Compra por revisar</span></span>}
              </td>
              <td className="px-3 py-2 text-right align-top"><span className={`${importeJornada} ${tonoJornada.venta}`}>{f.entregada === null ? "—" : `${cantidad(f.entregada)} ${unidad}`}</span></td>
              <td className="whitespace-nowrap px-3 py-2 text-right align-top"><span className={`${importeJornada} ${tonoJornada.venta}`}>{f.venta === null ? "—" : clp(f.venta)}</span></td>
              <td className="whitespace-nowrap px-3 py-2 text-right align-top"><span className={`${importeJornada} ${f.costo === null ? tonoJornada.pendiente : tonoJornada.informativo}`}>{f.costo === null ? f.p.pendiente_reprogramacion ? "Pendiente · reprogramación" : f.pendiente ? "Pendiente" : "—" : clp(f.costo)}</span></td>
              <td className="whitespace-nowrap px-3 py-2 text-right align-top">
                <span className={`${importeJornada} ${colorUtilidad(f.utilidad)}`}>{f.utilidad === null ? f.pendiente ? "Pendiente" : "—" : clp(f.utilidad)}</span>
                {f.utilidad !== null && f.venta !== null && <span className="block text-muted-foreground">{margen(f.utilidad, f.venta)}</span>}
              </td>
            </tr>;
          })}
          {filas.length === 0 && <tr><td colSpan={6} className="px-3 py-4 text-center text-muted-foreground">No hay productos para esta fecha.</td></tr>}
        </tbody>
        <tfoot className="border-t bg-muted/50 font-semibold">
          <tr>
            <th scope="row" colSpan={3} className="px-3 py-2">{ventaParcial ? "VENTA PARCIAL · RESUMEN" : incompleta ? "VENTA TOTAL · COSTO Y UTILIDAD PARCIALES" : "TOTAL"}</th>
            <td className="whitespace-nowrap px-3 py-2 text-right"><span className={`${importeJornada} ${tonoJornada.venta}`}>{filas.some(f => f.venta !== null) ? clp(suma("venta")) : "—"}</span></td>
            <td className="whitespace-nowrap px-3 py-2 text-right"><span className={`${importeJornada} ${utilidadTotal === null ? tonoJornada.pendiente : tonoJornada.informativo}`}>{costoReconocido}</span></td>
            <td className="whitespace-nowrap px-3 py-2 text-right">
              <span className={`${importeJornada} ${colorUtilidad(utilidadTotal)}`}>{utilidadTotal === null ? incompleta ? "Pendiente" : "—" : clp(utilidadTotal)}</span>
              {incompleta && <span className="mt-1 block text-[11px] font-normal"><span className={`${importeJornada} ${tonoJornada.pendiente}`}>Parcial</span></span>}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-3">
      <p className="font-semibold">{incompleta ? "UTILIDAD BRUTA ESTIMADA · SUBTOTAL CON COSTO" : "UTILIDAD BRUTA ESTIMADA TOTAL"}</p>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="text-xl"><span className={`${importeJornada} ${colorUtilidad(utilidadTotal)}`}>{utilidadTotal === null ? incompleta ? "Pendiente" : "—" : clp(utilidadTotal)}</span></p>
        <p className="text-muted-foreground">Margen{incompleta ? " parcial" : ""}: {margen(utilidadTotal, suma("ingreso"))}</p>
      </div>
    </div>
    <p className="text-[11px] text-muted-foreground">Importes definitivos de las líneas entregadas. Para las filas conciliadas se usa el costo medio de compra cuando cubre la cantidad entregada de la presentación. El gasto de adquisición corresponde a las compras de la jornada consultada. El margen considera las ventas de las filas con costo y excluye despacho y otros gastos.</p>
  </section>;
  return {
    detalle,
    costos,
    indicador: indicadorUtilidad(
      utilidadTotal === null ? incompleta ? "Pendiente" : "—" : clp(utilidadTotal),
      incompleta,
      utilidadTotal !== null && utilidadTotal < 0 ? "text-red-700" : utilidadTotal !== null && utilidadTotal > 0 ? "text-emerald-700" : "text-muted-foreground",
    ),
  };
}
