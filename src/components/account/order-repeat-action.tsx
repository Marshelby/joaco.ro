"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Menu } from "@base-ui/react/menu";
import { MoreHorizontal, Repeat2, XCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";

import { cancelarPedidoCliente, prepararRepeticionPedido, type ResultadoPrepararRepeticion } from "@/app/(customer)/mi-cuenta/pedidos/actions";
import { useCart, type ModoCargaCarrito, type ResultadoCargaCarrito } from "@/components/cart/cart-provider";
import { Button } from "@/components/ui/button";
import { PendingButton } from "@/components/ui/pending-button";
import { promotionCartEnabled } from "@/config/promotion-checkout";
import { ROUTES } from "@/config/routes";
import type { EstadoPedidoCuenta } from "@/lib/account/pedidos";
import type { PromocionCuenta } from "@/lib/account/pedido-promociones";
import { consultarVersionesPromocionales, mensajesPromocion, revisarPromocion, type IncidenciaPromocional, type VersionPromocional } from "@/lib/cart-promotions";
import { formatearCantidadPreparacionEntrega } from "@/lib/delivery-preparation-quantity";
import { formatCLP } from "@/lib/formatters";

type RepeticionPreparada = Extract<ResultadoPrepararRepeticion, { estado: "ok" }>;
type OpcionPromocion = {
  pack: PromocionCuenta;
  version: VersionPromocional | null;
  incidencia: IncidenciaPromocional | null;
};
type RepeticionPendiente = RepeticionPreparada & { opciones: OpcionPromocion[]; revision: string };
type DecisionPromocion = "incluir" | "excluir";

async function revisarPacks(packs: readonly PromocionCuenta[]): Promise<OpcionPromocion[]> {
  const ids = [...new Set(packs.flatMap((pack) => pack.versionCandidataId
    ? [pack.versionId, pack.versionCandidataId] : [pack.versionId]))];
  const validacion = await consultarVersionesPromocionales(ids);
  return packs.map((pack) => {
    const original = validacion.get(pack.versionId);
    const candidata = pack.versionCandidataId ? validacion.get(pack.versionCandidataId) : null;
    const vigente = original?.estado === "vigente" ? original : candidata?.estado === "vigente" ? candidata : null;
    const limite = vigente ? revisarPromocion({
      tipo: "promocion", version: vigente.version, unidades: pack.unidades, revisionSeleccion: "",
    }) : null;
    return {
      pack,
      version: limite ? null : vigente?.version ?? null,
      incidencia: limite ?? (original?.estado === "vigente" ? null : original?.estado ?? "red_temporal"),
    };
  });
}

function presentacionPack(cantidad: number, presentacion: string | null, unidad: string,
  modo: PromocionCuenta["componentes"][number]["modoCantidad"], contenido: number | null) {
  const fisica = formatearCantidadPreparacionEntrega(cantidad, presentacion, unidad, modo);
  const formato = contenido === null ? "" : ` · Formato ${contenido.toLocaleString("es-CL")} ${unidad}`;
  return [fisica, presentacion].filter(Boolean).join(" · ") + formato;
}

function ComparacionPack({ pack, version }: { pack: PromocionCuenta; version: VersionPromocional }) {
  const subtotal = BigInt(version.total_promocional_clp) * BigInt(pack.unidades);
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div>
        <p className="font-semibold">Pedido anterior</p>
        <p>{formatCLP(BigInt(pack.precioPack))} por pack · {formatCLP(BigInt(pack.subtotal))} en total</p>
        <ul className="mt-2 space-y-1">{pack.componentes.map((item) => <li key={item.id}>
          {item.nombre} · {presentacionPack(item.cantidad, item.presentacion, item.unidad, item.modoCantidad, item.contenidoPresentacion)}
        </li>)}</ul>
      </div>
      <div>
        <p className="font-semibold">Versión vigente · {version.nombre}</p>
        <p>{formatCLP(BigInt(version.total_promocional_clp))} por pack · {formatCLP(subtotal)} en total</p>
        <ul className="mt-2 space-y-1">{version.componentes.map((item, indice) => <li key={indice}>
          {item.nombre} · {presentacionPack(item.cantidad * pack.unidades, item.presentacion, item.unidad, item.modo_cantidad, item.contenido_presentacion)}
        </li>)}</ul>
      </div>
    </div>
  );
}

const etiquetasOmitidas = {
  producto_no_disponible: "Producto no disponible",
  presentacion_no_disponible: "Presentación no disponible",
  cantidad_invalida: "La cantidad original ya no es válida",
} as const;

function construirFeedback(resultado: ResultadoCargaCarrito, repeticion: RepeticionPendiente, excluidas: number) {
  const cargadas = resultado.agregadas + resultado.fusionadas;
  const motivos: string[] = [...new Set(repeticion.lineasOmitidas.map((linea) => etiquetasOmitidas[linea.motivo]))];
  if (resultado.omitidas > 0) motivos.push("Hay productos que superan los límites actuales del carrito.");
  if (excluidas) motivos.push(`Promociones excluidas: ${excluidas}.`);

  return {
    mensaje: cargadas === 1 ? "Se agregó 1 línea al carrito." : `Se agregaron ${cargadas} líneas al carrito.`,
    detalle: motivos.join(" · ") || null,
  };
}

export function OrderRepeatAction({ pedidoId, numeroPedido, estado }: { pedidoId: string; numeroPedido: string; estado: EstadoPedidoCuenta }) {
  const router = useRouter();
  const { numeroItems, cargarRepeticion, isHydrated, obtenerRevisionCheckout } = useCart();
  const [resolviendo, setResolviendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [decisiones, setDecisiones] = useState<Record<string, DecisionPromocion>>({});
  const [errorRepeticion, setErrorRepeticion] = useState<string | null>(null);
  const [dialogoAbierto, setDialogoAbierto] = useState(false);
  const [dialogoCancelacionAbierto, setDialogoCancelacionAbierto] = useState(false);
  const [pendiente, setPendiente] = useState<RepeticionPendiente | null>(null);
  const [feedback, setFeedback] = useState<{ mensaje: string; detalle: string | null } | null>(null);
  const [resultadoCancelacion, cancelar, cancelando] = useActionState(cancelarPedidoCliente, {});
  const dialogoCancelacionVisible = dialogoCancelacionAbierto && !resultadoCancelacion.cancelado && !resultadoCancelacion.refrescar;

  useEffect(() => {
    if (!resultadoCancelacion.refrescar && !resultadoCancelacion.cancelado) return;
    router.refresh();
  }, [resultadoCancelacion.cancelado, resultadoCancelacion.refrescar, router]);

  const aplicarRepeticion = async (
    repeticion: RepeticionPendiente,
    modo: ModoCargaCarrito,
    seleccion: Readonly<Record<string, DecisionPromocion>>,
  ) => {
    const packs = promotionCartEnabled ? repeticion.opciones.flatMap(({ pack, version }) =>
      seleccion[pack.id] === "incluir" && version ? [{ version, unidades: pack.unidades }] : []) : [];
    setAplicando(true);
    setErrorRepeticion(null);
    const resultado = await cargarRepeticion(repeticion.lineasValidas, packs, modo, repeticion.revision);
    setAplicando(false);
    if (resultado.estado !== "cargado") {
      const mensaje = resultado.estado === "seleccion_modificada" ? "El carrito cambió. Vuelve a preparar la repetición."
        : resultado.estado === "almacenamiento" ? "No pudimos guardar el carrito. Intenta nuevamente."
        : resultado.estado === "promociones_deshabilitadas" ? "Por ahora no se pueden agregar promociones al carrito."
        : resultado.estado === "sin_lineas" ? "No hay líneas que se puedan agregar."
        : mensajesPromocion[resultado.estado];
      const detalle = resultado.nombre ? `${resultado.nombre}. ${mensaje}` : mensaje;
      if (dialogoAbierto) setErrorRepeticion(detalle);
      else setFeedback({ mensaje: detalle, detalle: null });
      return;
    }
    setFeedback(construirFeedback(resultado.resultado, repeticion, repeticion.promociones.length - packs.length));
    setDialogoAbierto(false);
    setPendiente(null);
  };

  const iniciarRepeticion = async () => {
    if (resolviendo || aplicando || !isHydrated) return;
    const revision = obtenerRevisionCheckout();
    if (revision === null) {
      setFeedback({ mensaje: "El carrito no está listo. Intenta nuevamente.", detalle: null });
      return;
    }
    setResolviendo(true);
    setFeedback(null);
    setErrorRepeticion(null);

    try {
      const resultado = await prepararRepeticionPedido(pedidoId);
      if (resultado.estado !== "ok") {
        setFeedback({ mensaje: "No fue posible preparar el pedido. Inténtalo nuevamente.", detalle: null });
        return;
      }
      if (!resultado.lineasValidas.length && !resultado.promociones.length) {
        const motivos = [...new Set(resultado.lineasOmitidas.map((linea) => etiquetasOmitidas[linea.motivo]))];
        setFeedback({ mensaje: "Los productos de este pedido ya no están disponibles para volver a agregarlos.", detalle: motivos.join(". ") || null });
        return;
      }

      if (!promotionCartEnabled && !resultado.lineasValidas.length) {
        setFeedback({ mensaje: "Por ahora no se pueden agregar promociones al carrito.", detalle: null });
        return;
      }
      const opciones = promotionCartEnabled ? await revisarPacks(resultado.promociones) : [];
      const repeticion = { ...resultado, opciones, revision };
      if (!numeroItems && !opciones.length && !dialogoAbierto) {
        await aplicarRepeticion(repeticion, "reemplazar", {});
        return;
      }
      const iniciales: Record<string, DecisionPromocion> = {};
      for (const opcion of opciones) {
        if (!opcion.incidencia) iniciales[opcion.pack.id] = "incluir";
      }
      setDecisiones(iniciales);
      setPendiente(repeticion);
      setDialogoAbierto(true);
    } catch {
      const mensaje = "No fue posible validar las promociones. Intenta nuevamente.";
      if (dialogoAbierto) setErrorRepeticion(mensaje);
      else setFeedback({ mensaje, detalle: null });
    } finally {
      setResolviendo(false);
    }
  };

  const resuelto = pendiente?.opciones.every(({ pack }) => decisiones[pack.id] !== undefined);
  const hayLineas = pendiente && (pendiente.lineasValidas.length > 0
    || pendiente.opciones.some(({ pack }) => decisiones[pack.id] === "incluir"));

  return (
    <div className="relative shrink-0">
      <Menu.Root modal={false}>
        <Menu.Trigger className="inline-flex size-11 items-center justify-center rounded-lg text-muted-foreground outline-none transition-[background-color,color,transform] duration-[var(--motion-fast)] ease-[var(--motion-ease-standard)] hover:bg-muted hover:text-foreground active:translate-y-px focus-visible:ring-3 focus-visible:ring-ring/50" aria-label={`Opciones del pedido ${numeroPedido}`}>
          <MoreHorizontal className="size-5" aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="bottom" align="end" sideOffset={8} className="z-50">
            <Menu.Popup className="motion-menu-content min-w-48 rounded-lg border border-border bg-card p-1 shadow-lg outline-none">
              <Menu.Item onClick={iniciarRepeticion} disabled={resolviendo || aplicando || !isHydrated} className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-3 text-sm font-medium text-foreground outline-none data-[highlighted]:bg-muted data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50">
                <Repeat2 className="size-4" aria-hidden="true" />
                {resolviendo ? "Preparando…" : isHydrated ? "Repetir pedido" : "Cargando carrito…"}
              </Menu.Item>
              {estado === "recibido" ? <>
                <div className="my-1 border-t border-border" />
                <Menu.Item onClick={() => { setFeedback(null); setDialogoCancelacionAbierto(true); }} className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-3 text-sm font-medium text-destructive outline-none data-[highlighted]:bg-destructive/10">
                  <XCircle className="size-4" aria-hidden="true" />
                  Cancelar pedido
                </Menu.Item>
              </> : null}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>

      <Dialog.Root open={dialogoAbierto} onOpenChange={(abierto) => { if (!aplicando && !resolviendo) setDialogoAbierto(abierto); }}>
        <Dialog.Portal>
          <Dialog.Backdrop className="motion-dialog-backdrop fixed inset-0 z-50 bg-foreground/25" />
          <Dialog.Viewport className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
            <Dialog.Popup className="motion-dialog-content max-h-[85dvh] w-full max-w-xl overflow-y-auto rounded-2xl border border-border bg-card p-5 shadow-xl outline-none sm:p-6">
              <Dialog.Title className="text-lg font-semibold tracking-tight text-foreground">Repetir pedido {numeroPedido}</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">Los productos normales se agregan con sus precios actuales. Puedes combinar la selección con tu carrito o reemplazarlo.</Dialog.Description>
              {pendiente?.lineasOmitidas.length ? <ul className="mt-3 space-y-1 text-sm text-muted-foreground">{pendiente.lineasOmitidas.map((linea) => <li key={linea.itemPedidoId}>
                {linea.nombreProductoSnapshot} · {etiquetasOmitidas[linea.motivo]}
              </li>)}</ul> : null}
              {!promotionCartEnabled && pendiente?.promociones.length ? <p className="mt-3 text-sm">Las promociones del pedido quedan excluidas de la repetición.</p> : null}
              {pendiente?.opciones.map(({ pack, version, incidencia }) => {
                const reemplazo = version && version.version_publica_id !== pack.versionId;
                return <fieldset key={pack.id} className="mt-4 min-w-0 space-y-2 rounded-xl border border-[#b28c4f] bg-[#fff9ed] px-3 pb-3 text-sm text-[#574a38]" disabled={aplicando || resolviendo}>
                  <legend className="px-1 font-semibold">{pack.nombre} · {pack.unidades} {pack.unidades === 1 ? "pack" : "packs"}</legend>
                  {incidencia ? <p>{mensajesPromocion[incidencia]}. {!version ? "No hay una versión vigente disponible para esta selección." : null}</p> : null}
                  {reemplazo && version ? <ComparacionPack pack={pack} version={version} /> : version ? <p>{formatCLP(BigInt(version.total_promocional_clp))} por pack · {formatCLP(BigInt(version.total_promocional_clp) * BigInt(pack.unidades))} en total</p> : null}
                  {version ? <label className="flex min-h-9 items-center gap-2"><input type="radio" name={pack.id} checked={decisiones[pack.id] === "incluir"} onChange={() => setDecisiones((actuales) => ({ ...actuales, [pack.id]: "incluir" }))} />{reemplazo ? "Acepto sustituir por esta versión" : "Incluir este pack"}</label> : null}
                  <label className="flex min-h-9 items-center gap-2"><input type="radio" name={pack.id} checked={decisiones[pack.id] === "excluir"} onChange={() => setDecisiones((actuales) => ({ ...actuales, [pack.id]: "excluir" }))} />Excluir de la repetición</label>
                </fieldset>;
              })}
              {errorRepeticion ? <div className="mt-3 text-sm"><p role="alert" className="text-destructive">{errorRepeticion}</p><Button type="button" variant="outline" className="mt-2" onClick={iniciarRepeticion} disabled={aplicando || resolviendo}>Volver a validar</Button></div> : null}
              {resuelto && !hayLineas ? <p className="mt-3 text-sm text-muted-foreground">La selección quedó vacía. Puedes cerrar sin cambiar el carrito.</p> : null}
              <div className="mt-6 grid gap-3 sm:grid-cols-2">
                <Button type="button" variant="outline" className="w-full" disabled={!resuelto || !hayLineas || aplicando || resolviendo} onClick={() => pendiente && void aplicarRepeticion(pendiente, "fusionar", decisiones)}>Sumar al carrito actual</Button>
                <Button type="button" className="w-full" disabled={!resuelto || !hayLineas || aplicando || resolviendo} onClick={() => pendiente && void aplicarRepeticion(pendiente, "reemplazar", decisiones)}>{numeroItems ? "Reemplazar carrito" : "Cargar selección"}</Button>
              </div>
              <Dialog.Close disabled={aplicando || resolviendo} className="mt-3 min-h-11 w-full rounded-lg text-sm font-medium text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50">Cerrar</Dialog.Close>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root open={dialogoCancelacionVisible} onOpenChange={setDialogoCancelacionAbierto}>
        <Dialog.Portal>
          <Dialog.Backdrop className="motion-dialog-backdrop fixed inset-0 z-50 bg-foreground/25" />
          <Dialog.Viewport className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
            <Dialog.Popup className="motion-dialog-content w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl outline-none sm:p-6">
              <Dialog.Title className="text-lg font-semibold tracking-tight text-foreground">¿Cancelar este pedido?</Dialog.Title>
              <Dialog.Description className="mt-2 text-sm leading-6 text-muted-foreground">Puedes cancelar el pedido {numeroPedido} mientras Hidro Leufú aún no lo haya confirmado.</Dialog.Description>
              <p className="mt-2 text-sm text-muted-foreground">Una vez confirmado por nuestro equipo, ya no podrás cancelarlo desde tu cuenta.</p>
              <form action={cancelar} className="mt-5 space-y-4">
                <input type="hidden" name="pedidoId" value={pedidoId} />
                <label className="block text-sm font-medium text-foreground" htmlFor={`motivo-cancelacion-${pedidoId}`}>
                  Motivo <span className="font-normal text-muted-foreground">(opcional)</span>
                </label>
                <textarea id={`motivo-cancelacion-${pedidoId}`} name="motivo" maxLength={400} placeholder="Ej. Me equivoqué en las cantidades" className="mt-2 min-h-24 w-full resize-y rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50" disabled={cancelando} />
                {resultadoCancelacion.error ? <p aria-live="polite" className="motion-fade-in text-sm text-destructive">{resultadoCancelacion.error}</p> : null}
                <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                  <Button type="button" variant="outline" className="w-full sm:w-auto" onClick={() => setDialogoCancelacionAbierto(false)} disabled={cancelando}>Volver</Button>
                  <PendingButton type="submit" variant="destructive" pending={cancelando} pendingLabel="Cancelando…" className="w-full sm:w-auto">Cancelar pedido</PendingButton>
                </div>
              </form>
            </Dialog.Popup>
          </Dialog.Viewport>
        </Dialog.Portal>
      </Dialog.Root>

      {feedback ? <div className="motion-fade-in absolute right-0 top-full z-10 mt-2 w-[min(20rem,calc(100vw-2rem))] rounded-lg bg-muted px-3 py-2 text-sm shadow-md" aria-live="polite"><p className="font-medium text-foreground">{feedback.mensaje}</p>{feedback.detalle ? <p className="mt-1 leading-5 text-muted-foreground">{feedback.detalle}</p> : null}<Link href={ROUTES.cart} className="mt-2 inline-flex min-h-9 items-center text-sm font-semibold text-primary outline-none hover:text-primary/75 focus-visible:ring-3 focus-visible:ring-ring/50">Ver carrito</Link></div> : null}
    </div>
  );
}
