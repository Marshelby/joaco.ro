"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Minus, Plus, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { OrderPromotionLines, type GrupoPromocionEntrega, type ReferenciaPromocionEntrega } from "@/components/admin/order-promotion-lines";
import { Button, buttonVariants } from "@/components/ui/button";
import type { ItemPreparacionPedidoAdmin } from "@/lib/admin/pedidos";
import { KG_QUANTITY_INPUT_STEP, KG_QUANTITY_STEP, roundQuantity } from "@/lib/cart-quantity";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";
import { formatCLP } from "@/lib/formatters";

import { useRouter } from "next/navigation";
import { confirmarEntregaTodoCorrecto, cargarVistaEntrega, recuperarEntrega, type BalanceEntrega, type SolicitudConCobro, type ResumenEntregaTodoCorrecto } from "./entrega-actions";

import { confirmarEntregaDiferencias } from "./diferencias-actions";

import { solicitudValida, cobroValido } from "./entrega-validacion";
import { valorarVistaEntrega, balanceVistaEntrega, type DatosVistaEntrega } from "./entrega-preview";

export type ItemVistaEntrega = Pick<ItemPreparacionPedidoAdmin, "id" | "nombreProducto" | "nombrePresentacion" | "unidad" | "cantidad" | "modoCantidadSnapshot" | "cantidadPreparada" | "importeOriginal" | "importeOperativo"> & { referencia?: ReferenciaPromocionEntrega | null };

type Props = {
  habilitada: boolean;
  motivoBloqueo: string | null;
  pedidoId: string;
  versionEsperada: number;
  numero: string;
  cliente: string;
  items: readonly ItemVistaEntrega[];
  promociones?: readonly GrupoPromocionEntrega[];
  acciones?: { cargar: typeof cargarVistaEntrega; confirmar: typeof confirmarEntregaTodoCorrecto; diferencias: typeof confirmarEntregaDiferencias; recuperar: typeof recuperarEntrega };
  totalReferencia: number;
};
type Metodo = "efectivo" | "transferencia" | "ambos" | "pendiente";
const campo = "mt-1 min-h-11 w-full rounded-lg border border-input bg-background px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";
const numeroValido = (valor: string) => valor.trim() !== "" && Number.isFinite(Number(valor)) && Number(valor) >= 0;

export function EntregaVisualDialog(props: Props) {
  const [abierto, setAbierto] = useState(false);
  const [pendiente, setPendiente] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const router = useRouter();
  useEffect(() => {
    try {
      const existe = !!sessionStorage.getItem(`entrega-pendiente:${props.pedidoId}`);
      setPendiente(existe);
      if (existe) setAbierto(true);
    } catch { /* La carga del modal explica el error de almacenamiento. */ }
  }, [props.pedidoId]);
  const alConfirmar = useCallback((mensaje: string) => {
    setPendiente(false); setAviso(mensaje); setAbierto(false); router.refresh();
  }, [router]);
  return <Dialog.Root open={abierto} onOpenChange={(valor) => {
    setAbierto(valor);
    try { setPendiente(!!sessionStorage.getItem(`entrega-pendiente:${props.pedidoId}`)); } catch { /* Se conserva el estado actual. */ }
  }}>
    <Dialog.Trigger type="button" disabled={!!aviso || (!props.habilitada && !pendiente)} className={buttonVariants({ variant: null, className: "bg-green-700 text-white hover:bg-green-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green-600" })}>Entregado</Dialog.Trigger>
    {props.motivoBloqueo ? <p role="status" className="w-full text-xs text-muted-foreground">{props.motivoBloqueo}</p> : null}
    {aviso ? <p role="status" className="w-full text-sm font-semibold">{aviso}</p> : null}
    <Dialog.Portal>
      <Dialog.Backdrop className="motion-dialog-backdrop fixed inset-0 z-50 bg-foreground/30" />
      <Dialog.Viewport className="fixed inset-0 z-50 flex items-end justify-center p-2 sm:items-center sm:p-4">
        <ContenidoEntrega {...props} onConfirmada={alConfirmar} />
      </Dialog.Viewport>
    </Dialog.Portal>
  </Dialog.Root>;
}

function ContenidoEntrega({ habilitada, pedidoId, versionEsperada, numero, cliente, items, promociones, totalReferencia: referenciaOriginal, acciones, onConfirmada }: Props & { onConfirmada: (mensaje: string) => void }) {
  const id = useId();
  const bloqueo = useRef(false);
  const intento = useRef<SolicitudConCobro | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [balancePrevisto, setBalancePrevisto] = useState<BalanceEntrega | null>(null);
  const [yaEntregado, setYaEntregado] = useState(false);
  const [datosVista, setDatosVista] = useState<DatosVistaEntrega | null>(null);
  const almacenamiento = `entrega-pendiente:${pedidoId}`;
  const tipoIntento = useRef(false);
  const confirmado = useRef(false);
  const [recuperada, setRecuperada] = useState(false);
  const [exito, setExito] = useState<BalanceEntrega | null>(null);
  function limpiarSolicitudConfirmada() {
    // Un fallo de almacenamiento no convierte un comprobante real en un fallo de entrega.
    // Si la clave permanece, la próxima apertura solo recuperará el mismo resultado.
    try { sessionStorage.removeItem(almacenamiento); } catch { /* La recuperación sigue siendo idempotente. */ }
  }
  async function confirmar() {
    if (paso !== 3 || cargando || confirmado.current || bloqueo.current || exito || yaEntregado || (!intento.current && (!habilitada || !resultado || !resumen || !pagoValido || !balancePrevisto))) return;
    bloqueo.current = true;
    setEnviando(true);
    setEnviado(true);
    setError(null);
    if (!intento.current && resumen) {
      intento.current = { ...resumen.solicitud, p_cobro: cobro(), p_observacion: observacion.trim() || undefined };
      tipoIntento.current = diferencias;
      try { sessionStorage.setItem(almacenamiento, JSON.stringify({ solicitud: intento.current, diferencias })); }
      catch { setError("No fue posible conservar la solicitud para recuperarla. Habilita el almacenamiento de esta pestaña antes de confirmar."); intento.current = null; bloqueo.current = false; setEnviando(false); setEnviado(false); return; }
    }
    if (!intento.current) { bloqueo.current = false; setEnviando(false); return; }
    try {
      const respuesta = await (tipoIntento.current ? (acciones?.diferencias ?? confirmarEntregaDiferencias) : (acciones?.confirmar ?? confirmarEntregaTodoCorrecto))(intento.current);
      if (respuesta.yaEntregado) { confirmado.current = true; setYaEntregado(true); limpiarSolicitudConfirmada(); onConfirmada("Pedido confirmado por otra solicitud. Este intento no registró un cobro. Datos actualizados."); return; }
      if (!respuesta.resultado) { setError(respuesta.error ?? "No fue posible confirmar. Reintenta con la misma solicitud."); return; }
      confirmado.current = true;
      setRecuperada(respuesta.recuperada === true);
      setExito(respuesta.resultado);
      limpiarSolicitudConfirmada();
      onConfirmada(`${respuesta.recuperada ? "Comprobante recuperado, sin un nuevo cobro." : "Entrega y cobro registrados."} Deuda: ${formatCLP(respuesta.resultado.deuda_pendiente)} · Saldo a favor: ${formatCLP(respuesta.resultado.saldo_a_favor_generado)}`);
    } catch {
      try {
        const recuperada = await (acciones?.recuperar ?? recuperarEntrega)(intento.current!, tipoIntento.current);
        if (recuperada.resultado || recuperada.yaEntregado) {
          confirmado.current = !!(recuperada.resultado || recuperada.yaEntregado);
          setRecuperada(recuperada.recuperada === true);
          setExito(recuperada.resultado ?? null); setYaEntregado(!!recuperada.yaEntregado);
          limpiarSolicitudConfirmada(); onConfirmada("El pedido ya tiene una entrega confirmada. Datos actualizados.");
        } else setError(recuperada.error ?? "Resultado pendiente de verificar. Reintenta la misma solicitud.");
      } catch { setError("No hay conexión para recuperar el resultado. Reintenta la misma solicitud, incluso si el pedido ya aparece entregado."); }
    }
    finally { bloqueo.current = false; setEnviando(false); }
  }
  function cobro(): SolicitudConCobro["p_cobro"] {
    return { metodo: metodo === "pendiente" ? "por_pagar" : metodo!, efectivo: usaEfectivo ? Number(efectivo) : 0,
      transferencia: usaTransferencia ? Number(transferencia) : 0, confirmar_por_pagar: metodo === "pendiente" && confirmarDeuda };
  }
  const [resumen, setResumen] = useState<ResumenEntregaTodoCorrecto | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paso, setPaso] = useState(1);
  const [resultado, setResultado] = useState<"correcto" | "diferencias" | null>(null);
  const [cantidades, setCantidades] = useState<Record<string, string>>(() => Object.fromEntries(items.map((item) => [item.id, String(item.cantidadPreparada ?? 0)])));
  const [metodo, setMetodo] = useState<Metodo | null>(null);
  const [efectivo, setEfectivo] = useState("");
  const [transferencia, setTransferencia] = useState("");
  const [confirmarDeuda, setConfirmarDeuda] = useState(false);
  const [observacion, setObservacion] = useState("");
  const diferencias = resultado === "diferencias";
  const totalReferencia = resumen ? resumen.total : referenciaOriginal;
  useEffect(() => {
    if (confirmado.current) return;
    let vigente = true;
    async function cargar() {
      setCargando(true);
      try {
        const guardada = sessionStorage.getItem(almacenamiento);
        if (guardada) {
          const pendiente = JSON.parse(guardada);
          if (!solicitudValida(pendiente?.solicitud) || !cobroValido(pendiente?.solicitud) || pendiente.solicitud.p_pedido_id !== pedidoId || typeof pendiente.diferencias !== "boolean") throw new Error("Solicitud almacenada inválida. Requiere revisión antes de volver a confirmar.");
          if (!vigente) return;
          intento.current = pendiente.solicitud;
          tipoIntento.current = pendiente.diferencias;
          setEnviado(true); setPaso(3);
          const recuperada = await (acciones?.recuperar ?? recuperarEntrega)(pendiente.solicitud, pendiente.diferencias);
          if (!vigente) return;
          confirmado.current = !!(recuperada.resultado || recuperada.yaEntregado);
          setRecuperada(recuperada.recuperada === true);
          setExito(recuperada.resultado ?? null); setYaEntregado(!!recuperada.yaEntregado);
          setError(recuperada.error ?? null);
          if (recuperada.resultado || recuperada.yaEntregado) { limpiarSolicitudConfirmada(); onConfirmada("El pedido ya tiene una entrega confirmada. Datos actualizados."); }
          return;
        }
        const respuesta = await (acciones?.cargar ?? cargarVistaEntrega)(pedidoId, versionEsperada);
        if (vigente) { setDatosVista(respuesta.datos ?? null); setError(respuesta.error ?? null); }
      } catch (error) { if (vigente) setError(error instanceof Error ? error.message : "No fue posible cargar la entrega."); }
      finally { if (vigente) setCargando(false); }
    }
    void cargar();
    return () => { vigente = false; };
  }, [almacenamiento, pedidoId, versionEsperada, onConfirmada, acciones]);

  function continuar() {
    if (bloqueo.current || enviado || cargando || !datosVista) return;
    setError(null);
    try {
      if (paso === 1) {
        if (!resultado || (diferencias && !cantidadesValidas)) return;
        setResumen(valorarVistaEntrega(datosVista, cantidades, diferencias));
        setBalancePrevisto(null);
        setPaso(2);
      } else if (paso === 2 && resumen && pagoValido) {
        setBalancePrevisto(balanceVistaEntrega(resumen.total, datosVista.aplicadoPrevio, cobro()));
        setPaso(3);
      }
    } catch (error) { setError(error instanceof Error ? error.message : "Revisa los datos de entrega."); }
  }
  const usaEfectivo = metodo === "efectivo" || metodo === "ambos";
  const usaTransferencia = metodo === "transferencia" || metodo === "ambos";
  const recibido = (usaEfectivo && numeroValido(efectivo) ? Number(efectivo) : 0) + (usaTransferencia && numeroValido(transferencia) ? Number(transferencia) : 0);
  const saldo = totalReferencia - recibido;
  function fraccionable(item: ItemVistaEntrega) {
    return item.modoCantidadSnapshot === "kg_fraccionable" || (!item.modoCantidadSnapshot &&
      !/(saco|malla|caja|paquete|docena)/i.test(item.nombrePresentacion ?? "") && item.unidad.trim().toUpperCase() === "KG");
  }
  function cantidadValida(item: ItemVistaEntrega) {
    const texto = cantidades[item.id] ?? "";
    return /^\d+(\.\d{1,3})?$/.test(texto) && Number(texto) < 1e9 && (fraccionable(item) || Number.isInteger(Number(texto)))
      && (!item.referencia || Number(texto) <= (item.cantidadPreparada ?? 0));
  }
  function editarCantidad(itemId: string, valor: string) {
    setResumen(null);
    setBalancePrevisto(null);
    setError(null);
    setCantidades((actual) => ({ ...actual, [itemId]: valor }));
  }

  const cantidadesValidas = items.every(cantidadValida) && items.some(item => Number(cantidades[item.id]) !== item.cantidadPreparada);
  const pagoValido = Number.isSafeInteger(recibido) && metodo !== null && (!usaEfectivo || (numeroValido(efectivo) && Number.isSafeInteger(Number(efectivo)) && Number(efectivo) > 0)) && (!usaTransferencia || (numeroValido(transferencia) && Number.isSafeInteger(Number(transferencia)) && Number(transferencia) > 0)) && (metodo !== "pendiente" || confirmarDeuda);

  function elegirMetodo(siguiente: Metodo) {
    if (metodo === siguiente) return;
    // Repartir la referencia sin duplicarla al activar los dos medios.
    const baseEfectivo = usaEfectivo && numeroValido(efectivo) ? Number(efectivo) : 0;
    setEfectivo(siguiente === "efectivo" ? String(totalReferencia) : siguiente === "ambos" ? String(metodo === "transferencia" ? 0 : baseEfectivo || totalReferencia) : "");
    setTransferencia(siguiente === "transferencia" ? String(totalReferencia) : siguiente === "ambos" ? String(metodo === "transferencia" && numeroValido(transferencia) ? Number(transferencia) : Math.max(0, totalReferencia - (baseEfectivo || totalReferencia))) : "");
    setMetodo(siguiente);
    setConfirmarDeuda(false);
  }

  function mostrarLineas<Item extends { referencia?: ReferenciaPromocionEntrega | null }>(
    lineas: readonly Item[], renderLinea: (item: Item) => ReactNode, titulo: string,
  ) {
    return promociones
      ? <OrderPromotionLines items={lineas} grupos={promociones} renderLinea={renderLinea} titulo={titulo} abierto />
      : <ul className="space-y-2">{lineas.map(renderLinea)}</ul>;
  }

  const productosPreparados = mostrarLineas(items, item => {
    const formato = (valor: number) => formatearCantidadPreparacionEntrega(valor, item.nombrePresentacion, item.unidad, item.modoCantidadSnapshot);
    const enKg = fraccionable(item);
    const cantidad = Number(cantidades[item.id] ?? "");
    const anterior = Math.max(0, roundQuantity(cantidad - KG_QUANTITY_STEP));
    const siguiente = roundQuantity(cantidad + KG_QUANTITY_STEP);
    return <li key={item.id} className="rounded-xl border border-border p-3">
      <p className="break-words text-sm font-semibold">{item.nombreProducto}{item.nombrePresentacion ? ` · ${item.nombrePresentacion}` : ""}</p>
      <p className="mt-1 text-xs text-muted-foreground">{promociones ? "Enviado" : "Preparado"}: {item.cantidadPreparada === null ? "Sin registrar" : formato(item.cantidadPreparada)} · Solicitado: {formato(item.cantidad)}</p>
      <p className="mt-1 text-xs text-muted-foreground">Importe provisional de preparación: {formatCLP(item.importeOperativo ?? item.importeOriginal)}{item.importeOperativo === null ? " (referencia original)" : ""}</p>
      {paso === 1 && diferencias ? <div className="mt-3">
        <label className="block text-sm" htmlFor={`${id}-${item.id}`}>Cantidad realmente entregada ({enKg ? "kg" : "unidades o presentaciones"})</label>
        <div className="flex items-center gap-2">
          {enKg ? <Button type="button" variant="outline" size="icon" aria-label={`Restar 0,1 kg de ${item.nombreProducto}`}
            disabled={cargando || enviado || !cantidadValida(item) || cantidad === 0} onClick={() => editarCantidad(item.id, String(anterior))}><Minus aria-hidden="true" /></Button> : null}
          <input id={`${id}-${item.id}`} type="number" inputMode={enKg ? "decimal" : "numeric"} min="0" max={item.referencia ? item.cantidadPreparada ?? 0 : 999999999.999}
            step={enKg ? KG_QUANTITY_INPUT_STEP : 1} disabled={cargando || enviado}
            className={enKg ? `${campo} min-w-0 [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none` : campo}
            value={cantidades[item.id]} onChange={(event) => editarCantidad(item.id, event.target.value)} aria-invalid={!cantidadValida(item)} />
          {enKg ? <Button type="button" variant="outline" size="icon" aria-label={`Sumar 0,1 kg de ${item.nombreProducto}`}
            disabled={cargando || enviado || !cantidadValida(item) || siguiente >= 1e9 || (!!item.referencia && siguiente > (item.cantidadPreparada ?? 0))} onClick={() => editarCantidad(item.id, String(siguiente))}><Plus aria-hidden="true" /></Button> : null}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{enKg ? "Hasta tres decimales." : "Cantidades enteras."} {item.referencia ? "Entre cero y lo enviado." : "Se permite cero y superar lo preparado."}</p>
      </div> : <p className="mt-2 text-sm font-medium">Entregado: {formato(diferencias ? Number(cantidades[item.id]) : item.cantidadPreparada ?? 0)}</p>}
    </li>;
  }, "Productos del pedido");

  const productos = resumen && !(diferencias && paso === 1) ? <section className="space-y-3">
    <h3 className="text-sm font-semibold">Resumen para la entrega definitiva</h3>
    {mostrarLineas(resumen.productos.map(item => {
      const original = items.find(linea => linea.id === item.id);
      return { ...item, original, referencia: original?.referencia };
    }), item => {
      const formato = (cantidad: number) => formatearCantidadPreparacionEntrega(
        cantidad, item.presentacion, item.unidad, item.original?.modoCantidadSnapshot ?? null,
      );
      return <li key={item.id} className="rounded-lg border border-border p-2.5 text-sm">
        <p className="font-semibold">{item.nombre}{item.presentacion ? ` · ${item.presentacion}` : ""}</p>
        {promociones || diferencias ? <p className="text-xs text-muted-foreground">
          Solicitado: {formato(item.original?.cantidad ?? 0)} · {promociones ? "Enviado" : "Preparado"}: {formato(item.original?.cantidadPreparada ?? 0)} · A confirmar: {formato(item.cantidad)}
        </p> : <p>Preparado / a entregar: {formato(item.cantidad)}</p>}
        <p>Importe para confirmar: {formatCLP(item.importe)}</p>
      </li>;
    }, "Productos e importes")}
    <div className="space-y-1 text-sm"><p>Subtotal: {formatCLP(resumen.subtotal)}</p><p>Entrega: {formatCLP(resumen.costoEntrega)}</p><p>Descuento: {formatCLP(resumen.descuento)}</p><p className="font-semibold">Total para confirmar: {formatCLP(resumen.total)}</p></div>
    <p className="text-xs text-muted-foreground">Incluye productos con cantidad cero. Estos importes serán definitivos solo al confirmar la entrega; todavía no se ha registrado una venta.</p>
  </section> : productosPreparados;

  const balance = <div className="space-y-2 rounded-xl bg-muted/50 p-3 text-sm" role="status" aria-live="polite" aria-atomic="true">
    <p className="flex flex-wrap justify-between gap-2"><span>Total de la entrega</span><strong>{formatCLP(totalReferencia)}</strong></p>
    <p className="flex flex-wrap justify-between gap-2"><span>Total recibido</span><strong>{formatCLP(recibido)}</strong></p>
    <p className="flex flex-wrap justify-between gap-2 font-semibold"><span>{diferencias && paso !== 3 ? "Saldo tras abonos anteriores" : metodo === "pendiente" ? "Deuda prevista" : (balancePrevisto && paso === 3 ? balancePrevisto.saldo_a_favor_generado > 0 : saldo < 0) ? "Saldo a favor" : "Monto pendiente"}</span><span>{diferencias && !(balancePrevisto && paso === 3) ? "Se calculará al continuar" : formatCLP(balancePrevisto && paso === 3 ? (balancePrevisto.saldo_a_favor_generado || balancePrevisto.deuda_pendiente) : Math.abs(saldo))}</span></p>
    <p className="text-xs text-muted-foreground">Simulación con los abonos anteriores consultados. El servidor volverá a verificar la deuda o el excedente al confirmar la entrega.</p>
  </div>;

  return <Dialog.Popup onSubmit={(event) => { event.preventDefault(); event.stopPropagation(); }} className="motion-dialog-content flex max-h-[calc(100dvh-1rem)] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl outline-none">
    <header className="flex shrink-0 items-start justify-between gap-3 border-b border-border p-4">
      <div className="min-w-0"><Dialog.Title className="text-lg font-semibold">Entrega del pedido {numero}</Dialog.Title><Dialog.Description className="mt-1 break-words text-sm text-muted-foreground">{cliente} · Confirmación de entrega y cobro</Dialog.Description></div>
      <Dialog.Close type="button" aria-label="Cerrar entrega" className="flex size-11 shrink-0 items-center justify-center rounded-lg hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"><X className="size-5" aria-hidden="true" /></Dialog.Close>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
      <ol aria-label="Pasos de entrega" className="mb-4 grid grid-cols-3 gap-2 text-xs">{["Productos", "Pago", "Resumen"].map((nombre, indice) => <li key={nombre} aria-current={paso === indice + 1 ? "step" : undefined} className={`rounded-lg px-2 py-2 text-center ${paso === indice + 1 ? "bg-primary text-primary-foreground font-semibold" : "bg-muted text-muted-foreground"}`}>{indice + 1}. {nombre}</li>)}</ol>
      <div className="space-y-4">
        {paso === 1 ? <>
          <fieldset className="space-y-2"><legend className="mb-2 font-semibold">¿Cómo fue la entrega?</legend>{([
            ["correcto", "Todo correcto", promociones ? "El cliente recibió exactamente los productos y cantidades enviados." : "El cliente recibió exactamente los productos y cantidades preparados."],
            ["diferencias", "Hubo diferencias", "Indica las cantidades realmente entregadas, incluyendo cero."],
          ] as const).map(([valor, titulo, texto]) => <label key={valor} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border p-3 ${resultado === valor ? "border-primary bg-primary/5" : "border-border"}`}><input type="radio" name={`${id}-resultado`} className="mt-1 size-4 accent-primary" checked={resultado === valor} disabled={cargando} onChange={() => { if (resultado !== valor) { setResumen(null); setBalancePrevisto(null); } setResultado(valor); setError(null); }} /><span><span className="block text-sm font-semibold">{titulo}</span><span className="mt-1 block text-xs text-muted-foreground">{texto}</span></span></label>)}</fieldset>
          {productos}
          <p className="text-sm font-semibold">Total provisional de referencia: {formatCLP(totalReferencia)}</p>
          {diferencias ? <p className="text-xs text-muted-foreground">Al continuar se calculará una vista previa con las reglas de precio autorizadas. Si no cambió ninguna cantidad, selecciona Todo correcto.</p> : null}
        </> : null}
        {paso === 2 ? <>
          {diferencias ? productos : null}
          <fieldset><legend className="mb-2 font-semibold">Método de pago del cliente</legend><div className="grid grid-cols-2 gap-2">{([["efectivo", "Efectivo"], ["transferencia", "Transferencia"], ["ambos", "Efectivo + Transferencia"], ["pendiente", "Por pagar"]] as const).map(([valor, titulo]) => <label key={valor} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border p-3 text-sm ${metodo === valor ? "border-primary bg-primary/5" : "border-border"}`}><input type="radio" name={`${id}-pago`} className="size-4 shrink-0 accent-primary" checked={metodo === valor} onChange={() => elegirMetodo(valor)} /><span>{titulo}</span></label>)}</div></fieldset>
          {metodo && metodo !== "pendiente" ? <><p className="text-xs text-muted-foreground">Montos en CLP, sin decimales. Puedes registrar abonos parciales o montos superiores al total. La precarga es solo una referencia.</p><div className="grid gap-3 sm:grid-cols-2">{usaEfectivo ? <label className="text-sm" htmlFor={`${id}-efectivo`}>Efectivo (CLP)<input id={`${id}-efectivo`} type="number" inputMode="numeric" min="0" step="1" className={campo} value={efectivo} onChange={(event) => setEfectivo(event.target.value)} /></label> : null}{usaTransferencia ? <label className="text-sm" htmlFor={`${id}-transferencia`}>Transferencia (CLP)<input id={`${id}-transferencia`} type="number" inputMode="numeric" min="0" step="1" className={campo} value={transferencia} onChange={(event) => setTransferencia(event.target.value)} /></label> : null}</div></> : null}
          {metodo === "pendiente" ? <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3"><p className="text-sm">No se recibe pago. El saldo pendiente se revisará en el resumen antes de confirmar.</p><label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 text-sm"><input type="checkbox" className="mt-1 size-4 shrink-0 accent-primary" checked={confirmarDeuda} onChange={(event) => setConfirmarDeuda(event.target.checked)} /><span>Confirmo que el cliente dejaría esta entrega por pagar. La entrega quedará registrada con su saldo pendiente.</span></label></div> : null}
          {balance}
          {metodo && !pagoValido && metodo !== "pendiente" ? <p className="text-xs text-destructive">Ingresa montos enteros CLP mayores a cero en cada medio seleccionado.</p> : null}
        </> : null}
        {paso === 3 && !intento.current ? <><h2 className="font-semibold">Revisar entrega</h2><p className="text-sm text-muted-foreground">Simulación previa: esta revisión no registra la entrega ni el cobro. Se guardarán únicamente al pulsar Confirmar entrega.</p><p className="text-sm text-muted-foreground">{diferencias ? "Hubo diferencias · vista previa con reglas autorizadas" : "Todo correcto · coincide con lo preparado"}</p>{productos}<label className="block text-sm" htmlFor={`${id}-observacion`}>Observaciones de entrega (opcional)<textarea id={`${id}-observacion`} className={`${campo} min-h-24 py-2`} maxLength={2000} value={observacion} onChange={(event) => setObservacion(event.target.value)} /><span className="mt-1 block text-xs text-muted-foreground">Se guardará con tu autoría y fecha junto con la confirmación.</span></label><section className="space-y-2"><h3 className="text-sm font-semibold">Método de pago del cliente</h3><p className="text-sm">{metodo === "pendiente" ? "Por pagar · confirmación adicional aceptada" : metodo === "ambos" ? "Efectivo + Transferencia" : metodo === "efectivo" ? "Efectivo" : "Transferencia"}</p>{usaEfectivo ? <p className="text-sm">Efectivo: {formatCLP(Number(efectivo))}</p> : null}{usaTransferencia ? <p className="text-sm">Transferencia: {formatCLP(Number(transferencia))}</p> : null}{balance}</section></> : null}
        {paso === 3 && intento.current ? <p className="text-sm">Solicitud de confirmación conservada · Observaciones: {intento.current.p_observacion || "Sin observaciones"} · {tipoIntento.current ? "Hubo diferencias" : "Todo correcto"} · Efectivo: {formatCLP(intento.current.p_cobro.efectivo)} · Transferencia: {formatCLP(intento.current.p_cobro.transferencia)}. Al abrir solo se consulta si ya fue confirmada; esta recuperación no registra otra entrega ni otro cobro. Si no hay comprobante, únicamente Reintentar confirmación puede reenviar la misma solicitud.</p> : null}
      </div>
    </div>
    <footer className="shrink-0 space-y-2 border-t border-border bg-card p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
      {yaEntregado ? <p role="status" className="text-sm font-semibold">Este pedido ya fue confirmado mediante otra solicitud. No se registró el cobro de este intento. Se actualizó su estado; puedes cerrar.</p> : null}
      {exito ? <p role="status" className="text-sm font-semibold">{recuperada ? "Comprobante recuperado de una solicitud previamente confirmada. No se registró un nuevo cobro." : "Entrega y cobro registrados."} Deuda: {formatCLP(exito.deuda_pendiente)} · Saldo a favor generado: {formatCLP(exito.saldo_a_favor_generado)}</p> : null}
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      <div className="flex gap-2">{paso > 1 ? <Button type="button" variant="outline" disabled={cargando || enviado} onClick={() => { setBalancePrevisto(null); setPaso(paso - 1); }}>Atrás</Button> : <Dialog.Close render={<Button type="button" variant="outline" />}>Cancelar</Dialog.Close>}{paso < 3 ? <Button key="continuar" type="button" className="min-w-0 flex-1" disabled={!datosVista || cargando || enviado || (paso === 1 ? !resultado || (diferencias && !cantidadesValidas) : !pagoValido)} onClick={continuar}>{cargando ? "Preparando resumen…" : "Continuar"}</Button> : <Button key="confirmar" type="button" className="min-w-0 flex-1" disabled={cargando || enviando || !!exito || yaEntregado || (!intento.current && (!habilitada || !resultado || !resumen || !pagoValido || !balancePrevisto))} onClick={(event) => { if (event.detail > 1) return; void confirmar(); }} aria-describedby={`${id}-aviso`}>{enviando ? "Confirmando…" : enviado && !exito ? "Reintentar confirmación" : "Confirmar entrega"}</Button>}</div>
      <p id={`${id}-aviso`} className="text-center text-xs text-muted-foreground">La entrega y el pago se registran juntos. Tras enviar, los reintentos conservan la misma clave, versión, cantidades y cobro.</p>
    </footer>
  </Dialog.Popup>;
}
