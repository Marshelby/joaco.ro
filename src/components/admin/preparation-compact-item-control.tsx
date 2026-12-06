"use client";

import { createContext, useContext, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { guardarAvancePreparacion } from "@/app/(admin)/admin/rutas/preparacion-actions";
import { KG_QUANTITY_INPUT_STEP, KG_QUANTITY_STEP, hasQuantityPrecision, roundQuantity } from "@/lib/cart-quantity";
import { formatCLP } from "@/lib/formatters";
import { Button } from "@/components/ui/button";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";
import { resolverModoCantidadPreparacion } from "@/lib/order-preparation";
import type { ItemPreparacionPedidoAdmin } from "@/lib/admin/pedidos";

function importePromocional(item: ItemPreparacionPedidoAdmin, cantidad: number) {
  if (!item.referencia || !hasQuantityPrecision(cantidad) || cantidad < 0 || cantidad > item.cantidad ||
      (!Number.isInteger(cantidad) && item.modoCantidadSnapshot !== "kg_fraccionable")) return null;

  // numeric(12,3) permite recuperar las milésimas sin perder un entero.
  // El prorrateo de Fase 05 usa división entera con los empates hacia arriba.
  const solicitada = BigInt(Math.round(item.cantidad * 1000));
  const preparada = BigInt(Math.round(cantidad * 1000));
  const asignado = BigInt(item.referencia.totalAsignado);
  const dos = BigInt(2);
  return (dos * preparada * asignado + solicitada) / (dos * solicitada);
}

function useGuardadoPedido() {
  const versionGuardada = useRef(0);
  const enviando = useRef(false);
  const [ocupado, setOcupado] = useState(false);
  return { versionGuardada, enviando, ocupado, setOcupado };
}

const GuardadoPedidoContexto = createContext<ReturnType<typeof useGuardadoPedido> | null>(null);

export function GuardadoPreparacionPedido({ children }: { children: ReactNode }) {
  const guardado = useGuardadoPedido();
  return <GuardadoPedidoContexto.Provider value={guardado}>{children}</GuardadoPedidoContexto.Provider>;
}

export function PreparationCompactItemControl({ item, version, soloLectura = false, cantidadEnviada = 0, soloPreparacion = false }: {
  item: ItemPreparacionPedidoAdmin; version: number; soloLectura?: boolean; cantidadEnviada?: number; soloPreparacion?: boolean;
}) {
  const router = useRouter();
  const contexto = useContext(GuardadoPedidoContexto);
  const guardadoLocal = useGuardadoPedido();
  const { versionGuardada, enviando, ocupado, setOcupado } = contexto ?? guardadoLocal;
  const [borrador, setBorrador] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [ultimoGuardado, setUltimoGuardado] = useState<{ version: number; cantidad: number } | null>(null);
  const [conflicto, setConflicto] = useState<number | null>(null);
  const solicitud = useRef<{ version: number; clave: string } | null>(null);
  const [pendiente, iniciar] = useTransition();
  const cantidadGuardada = ultimoGuardado !== null && ultimoGuardado.version > version ? ultimoGuardado.cantidad : item.cantidadPreparada;
  const esperandoRevision = conflicto !== null && version <= conflicto;
  const modo = resolverModoCantidadPreparacion(item);
  const fraccionable = modo === "kg_fraccionable";
  const pasoEntrada = fraccionable ? KG_QUANTITY_INPUT_STEP : 1;
  const paso = fraccionable ? KG_QUANTITY_STEP : 1;
  const maximo = item.referencia ? item.cantidad : 999999999.999;
  const cantidad = borrador ?? (cantidadGuardada === null ? "" : String(cantidadGuardada));
  const mostrarSugerencia = soloPreparacion && !soloLectura && cantidadGuardada === null && borrador === null;
  const valor = Number(cantidad);
  const importePrevisto = cantidad === "" ? null : importePromocional(item, valor);
  const confirmado = item.confirmadoExplicito && (ultimoGuardado === null || ultimoGuardado.version <= version);
  const cambios = cantidadGuardada === null ? cantidad !== "" : cantidad === "" || valor !== cantidadGuardada;
  const importeMostrado = confirmado && !cambios && item.importeOperativo !== null
    ? item.importeOperativo : importePrevisto;
  const formato = (n: number) => formatearCantidadPreparacionEntrega(n, item.nombrePresentacion, item.unidad, item.modoCantidadSnapshot);

  const estadoCargado = cantidadGuardada === null ? "Pendiente" : cantidadGuardada === 0 ? "Cero registrado" : cantidadGuardada < item.cantidad ? "Parcial" : cantidadGuardada === item.cantidad ? "Completo" : "Excedente";
  const colorCargado = cantidadGuardada === null || cantidadGuardada === 0 ? "bg-muted text-muted-foreground" : cantidadGuardada < item.cantidad ? "bg-amber-100 text-amber-900" : cantidadGuardada === item.cantidad ? "bg-emerald-100 text-emerald-900" : "bg-blue-100 text-blue-900";

  function editar(siguiente: string | null) {
    setBorrador(siguiente);
    if (conflicto === null) setError("");
    solicitud.current = null;
  }

  function aplicarSugerencia() {
    if (mostrarSugerencia && !pendiente) editar(String(item.cantidad));
  }

  function ajustarCantidad(direccion: -1 | 1) {
    if (!Number.isFinite(valor) || (direccion < 0 && valor <= 0)) return;
    const siguiente = Math.max(0, roundQuantity(valor + direccion * paso));
    if (siguiente <= maximo) editar(String(siguiente));
  }

  return <li className="py-3 text-sm">
    <form data-preparacion-pendiente={!soloLectura && (cambios || pendiente || esperandoRevision || (ultimoGuardado !== null && ultimoGuardado.version > version)) ? "true" : undefined} onSubmit={(evento) => {
      evento.preventDefault();
      if (soloLectura || pendiente || enviando.current || !cambios || esperandoRevision) return;
      const campo = evento.currentTarget.elements.namedItem("cantidadPreparada") as HTMLInputElement;
      if (!campo.reportValidity() || (item.referencia && importePrevisto === null)) return;
      const datos = new FormData(evento.currentTarget);
      // Un reintento sin respuesta conserva la clave y la versión del envío original.
      const intento = solicitud.current ?? {
        version: Math.max(version, versionGuardada.current),
        clave: crypto.randomUUID(),
      };
      solicitud.current = intento;
      datos.set("version", String(intento.version));
      datos.set("clave", intento.clave);
      enviando.current = true;
      setOcupado(true);
      iniciar(async () => {
        try {
          const resultado = await guardarAvancePreparacion(datos);
          if ("error" in resultado) {
            solicitud.current = null;
            setConflicto(resultado.conflicto ? intento.version : null);
            setError(resultado.error);
            return;
          }
          versionGuardada.current = Math.max(versionGuardada.current, resultado.version);
          setUltimoGuardado({ version: resultado.version, cantidad: valor });
          setBorrador(null);
          setConflicto(null);
          setError("");
          solicitud.current = null;
        } catch {
          setError("No se pudo verificar el guardado. Reintenta para recuperar el resultado de la misma solicitud.");
        } finally {
          enviando.current = false;
          setOcupado(false);
        }
      });
    }} className="space-y-2">
      <input type="hidden" name="itemPedidoId" value={item.id} />
      <div className={soloPreparacion ? "grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center" : "flex flex-wrap items-center justify-between gap-3"}>
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium">{item.nombreProducto}</p>
          {item.nombrePresentacion ? <p className="text-xs text-muted-foreground">{item.nombrePresentacion}</p> : null}
          {soloPreparacion ? <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
            <span>Solicitado: <strong>{formato(item.cantidad)}</strong></span>
            <span>Cargado: <strong>{cantidadGuardada === null ? "—" : formato(cantidadGuardada)}</strong></span>
            {cantidadGuardada !== null && cantidadGuardada !== item.cantidad ? <span>Diferencia: <strong>{cantidadGuardada > item.cantidad ? "+" : ""}{formato(cantidadGuardada - item.cantidad)}</strong></span> : null}
            <span className={`rounded px-1.5 py-0.5 font-semibold ${colorCargado}`}>{estadoCargado}</span>
          </div> : <>
            {!item.referencia && <>
              <p className="text-xs text-muted-foreground">Precio unitario histórico de referencia: {item.precioUnitarioHistorico == null ? "Sin dato" : formatCLP(item.precioUnitarioHistorico)} · {modo === "kg_fraccionable" ? "por KG" : "por unidad / presentación"}</p>
              <p className="text-xs text-muted-foreground">Subtotal solicitado: {formatCLP(item.importeOriginal)} · Preparación provisional: {item.importeOperativo == null ? "Sin importe confirmado" : formatCLP(item.importeOperativo)}</p>
            </>}
            <p className="text-xs text-muted-foreground">Solicitado: {formato(item.cantidad)} · Preparado: {cantidadGuardada === null ? "Sin preparar" : formato(cantidadGuardada)} · Enviado: {formato(cantidadEnviada)}</p>
          </>}
          {item.referencia && <div className="mt-1 space-y-0.5 text-xs text-muted-foreground">
            <p>Asignado a la línea: {formatCLP(BigInt(item.referencia.totalAsignado))} · {confirmado && !cambios ? "Importe confirmado" : "Importe previsto"}: {importeMostrado === null ? "—" : formatCLP(importeMostrado)}</p>
            <p>{confirmado ? "Confirmado" : cantidadGuardada === null ? "Sin preparar" : "Pendiente de confirmación"}{confirmado && item.motivoFaltante ? ` · ${item.motivoFaltante}` : ""}</p>
          </div>}
        </div>
        <div className="space-y-1">
          <label htmlFor={`cargada-${item.id}`} className="block text-xs">Cantidad cargada ({fraccionable ? "kg" : modo === "presentacion_cerrada" ? "presentaciones" : "unidades"})</label>
          <div className="flex items-center gap-1">
            {!soloLectura ? <Button type="button" variant="outline" size="sm" aria-label={`Restar cantidad de ${item.nombreProducto}`} disabled={pendiente || !Number.isFinite(valor) || valor <= 0} onClick={() => ajustarCantidad(-1)}>−</Button> : null}
            <input id={`cargada-${item.id}`} name="cantidadPreparada" type="number" inputMode={fraccionable ? "decimal" : "numeric"} min="0" max={maximo} step={pasoEntrada} required readOnly={soloLectura} disabled={pendiente} value={cantidad} placeholder={mostrarSugerencia ? String(item.cantidad) : undefined} onFocus={aplicarSugerencia} onClick={aplicarSugerencia} onChange={(e) => editar(e.target.value)} onKeyDown={(e) => {
              if (!fraccionable || soloLectura || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
              e.preventDefault();
              ajustarCantidad(e.key === "ArrowUp" ? 1 : -1);
            }} className={`h-9 w-24 rounded-md border border-input bg-background px-2 text-center placeholder:text-muted-foreground/60 ${fraccionable ? "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" : ""}`} />
            {!soloLectura ? <Button type="button" variant="outline" size="sm" aria-label={`Sumar cantidad de ${item.nombreProducto}`} disabled={pendiente || mostrarSugerencia || !Number.isFinite(valor) || roundQuantity(valor + paso) > maximo} onClick={() => ajustarCantidad(1)}>+</Button> : null}
          </div>
          {!soloLectura && cambios ? <div className="flex items-center gap-1"><Button type="button" size="sm" variant="outline" disabled={pendiente} onClick={() => { editar(null); setConflicto(null); setError(""); }}>Cancelar</Button><Button type="submit" size="sm" disabled={pendiente || ocupado || esperandoRevision || (!!item.referencia && importePrevisto === null)}>{pendiente ? "Guardando…" : conflicto !== null ? "Guardar tras revisar" : "Guardar"}</Button></div> : null}
          <p className="text-xs text-muted-foreground">{cantidad !== "" && Number.isFinite(valor) ? formato(valor) : "Ingresa una cantidad"}</p>
          {!soloLectura && item.referencia && cantidad !== "" && importePrevisto === null &&
            <p className="text-xs text-destructive">Ingresa una cantidad válida de hasta {formato(item.cantidad)}.</p>}
        </div>
      </div>
      {!soloPreparacion ? <div className="flex items-center gap-2"><progress className="h-2 min-w-0 flex-1 accent-primary" aria-label={`Progreso de ${item.nombreProducto}`} max={100} value={Math.min(100, Math.max(0, Number.isFinite(valor) && item.cantidad > 0 ? valor / item.cantidad * 100 : 0))} /><span className="text-xs">{Number.isFinite(valor) ? valor : 0} / {item.cantidad} · {Math.round(Math.min(100, Math.max(0, Number.isFinite(valor) && item.cantidad > 0 ? valor / item.cantidad * 100 : 0)))}%</span></div> : null}
      {(!soloPreparacion || error || ultimoGuardado || cambios) ? <p role="status" aria-live="polite" className="text-xs text-muted-foreground">{error || (soloPreparacion && cambios ? "Cambios sin guardar" : cantidadGuardada !== null ? `Cantidad guardada: ${formato(cantidadGuardada)}` : "Sin preparar: registra y guarda la cantidad cargada, incluso cero")}</p> : null}
      {!soloLectura && conflicto !== null && <div className="text-xs">
        <p>Cantidad vigente: {cantidadGuardada === null ? "Sin preparar" : formato(cantidadGuardada)}.</p>
        {esperandoRevision && <Button type="button" variant="outline" size="sm" onClick={() => router.refresh()}>Actualizar pedido</Button>}
        {!esperandoRevision && !cambios && <Button type="button" variant="outline" size="sm" onClick={() => { editar(null); setConflicto(null); setError(""); }}>Aceptar cantidad vigente</Button>}
      </div>}
    </form>
  </li>;
}
