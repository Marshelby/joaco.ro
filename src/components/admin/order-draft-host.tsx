"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ClipboardList, Minus, X } from "lucide-react";
import { comprobarIdentidadBorrador } from "@/app/(admin)/admin/pedidos/nuevo/actions";
import { buttonVariants } from "@/components/ui/button";
import { gruposPromocionPedido } from "@/lib/admin/pedido-promociones";
import type { LineaPedidoBorrador } from "@/lib/admin/pedido-borrador";
import { OrderCustomerSelection } from "./order-customer-selection";
import { OrderDraftContext, type IntentoPedido } from "./order-draft-storage";
import {
  precargarPedido, validarOrigenPedido, validarReferenciasPedido,
  type OrigenPedido, type PrecargaPedido, type UbicacionBorrador,
} from "./order-draft-source";
import type { SolicitudAsistente } from "./order-draft-provider";
import { OrderWizard } from "./order-wizard";

type Borrador = {
  esquema: 1;
  id: string;
  origen: OrigenPedido;
  precarga: PrecargaPedido;
  campos: Record<string, unknown>;
  intento: IntentoPedido | null;
};
type Confirmacion = { tipo: "cerrar" } | { tipo: "reemplazar"; origen: OrigenPedido };

function leerBorrador(clave: string): Borrador | null {
  const guardado = window.localStorage.getItem(clave);
  if (!guardado) return null;
  const valor: Borrador = JSON.parse(guardado);
  if (valor?.esquema !== 1 || typeof valor.id !== "string" || !valor.origen
    || !valor.precarga?.formulario || ![0, 1, 2, 4].includes(valor.precarga.paso)
    || !valor.campos || typeof valor.campos !== "object"
    || ["asistente.paso", "asistente.desbloqueado"].some((campo) =>
      Object.hasOwn(valor.campos, campo) && ![0, 1, 2, 3, 4].includes(valor.campos[campo] as number))) {
    throw new Error("No se pudo leer el borrador guardado en este navegador.");
  }
  // Los borradores anteriores no guardan este campo.
  for (const grupos of [
    valor.campos["productos.promociones"],
    valor.precarga.formulario.promocionesIniciales,
    valor.precarga.formulario.reciclado?.promociones,
  ]) {
    if (grupos !== undefined && !gruposPromocionPedido.safeParse(grupos).success) {
      throw new Error("No se pudieron leer los grupos promocionales guardados.");
    }
  }
  const packs = valor.campos["productos.packsHistoricos"];
  if (packs !== undefined && (!packs || typeof packs !== "object" || Array.isArray(packs)
    || Object.values(packs).some((cantidad) => cantidad !== null && typeof cantidad !== "string"))) {
    throw new Error("No se pudieron leer las cantidades de packs guardadas.");
  }
  return valor;
}

export default function OrderDraftHost({ identidad, solicitud, consumir }: {
  identidad: string; solicitud: SolicitudAsistente | null; consumir: (solicitud: SolicitudAsistente) => void;
}) {
  const clave = `hidroleufu:pedido-admin:v1:${identidad}`;
  const dialogo = useRef<HTMLDialogElement>(null);
  const focoContinuar = useRef<HTMLButtonElement>(null);
  const focoFormulario = useRef<HTMLElement | null>(null);
  const flotante = useRef<HTMLButtonElement>(null);
  const actual = useRef<Borrador | null>(null);
  const control = useRef<{ liberar: () => void } | null>(null);
  const adquiriendo = useRef<Promise<boolean> | null>(null);
  const vigente = useRef(false);
  const generacion = useRef(0);
  const ocupado = useRef(false);
  const carga = useRef(0);
  const ultimaEntrada = useRef<SolicitudAsistente | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [restaurado, setRestaurado] = useState(false);
  const [abierto, setAbierto] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [confirmacion, setConfirmacion] = useState<Confirmacion | null>(null);
  const [paso, setPaso] = useState(0);
  const [bloqueado, setBloqueado] = useState(false);
  const [aviso, setAviso] = useState("");
  const [error, setError] = useState("");
  const [errorGuardado, setErrorGuardado] = useState("");
  const [errorCarga, setErrorCarga] = useState<OrigenPedido | null>(null);
  const [destino, setDestino] = useState("");
  const [otraPestana, setOtraPestana] = useState(false);
  const router = useRouter();
  const idBorrador = borrador?.id;

  const liberarControl = useCallback(() => {
    control.current?.liberar();
    control.current = null;
  }, []);

  useLayoutEffect(() => {
    vigente.current = true;
    const turno = ++generacion.current;
    return () => {
      vigente.current = false;
      carga.current += 1;
      // El envío conserva el bloqueo aunque cambie el layout o se cierre sesión.
      queueMicrotask(() => {
        if (generacion.current === turno && !ocupado.current) liberarControl();
      });
    };
  }, [liberarControl]);

  const adoptar = useCallback((guardado: Borrador) => {
    actual.current = guardado;
    setBorrador(guardado);
    setRestaurado(true);
    setPaso(guardado.intento ? 4 : Number(guardado.campos["asistente.paso"] ?? guardado.precarga.paso));
  }, []);

  const obtenerControl = useCallback(() => {
    if (control.current) return Promise.resolve(true);
    if (adquiriendo.current) return adquiriendo.current;
    if (!navigator.locks) {
      setError("Este navegador no permite proteger el borrador entre pestañas. Abre el asistente en un navegador compatible con Web Locks.");
      return Promise.resolve(false);
    }
    const pendiente = new Promise<boolean>((resolver) => {
      void navigator.locks.request(clave, { ifAvailable: true }, async (lock) => {
        if (!vigente.current || !lock) {
          if (vigente.current) setOtraPestana(true);
          resolver(false);
          return;
        }
        let guardado: Borrador | null;
        try {
          await comprobarIdentidadBorrador(identidad);
          guardado = leerBorrador(clave);
        } catch {
          if (vigente.current) setError("No fue posible verificar la sesión o acceder al borrador de este navegador.");
          resolver(false);
          return;
        }
        if (!vigente.current) {
          resolver(false);
          return;
        }
        setOtraPestana(false);
        await new Promise<void>((liberar) => {
          control.current = { liberar };
          if (guardado) adoptar(guardado);
          resolver(true);
        });
      }).catch(() => {
        if (vigente.current) setError("No fue posible obtener acceso exclusivo al borrador.");
        resolver(false);
      });
    });
    adquiriendo.current = pendiente;
    void pendiente.finally(() => { adquiriendo.current = null; });
    return pendiente;
  }, [adoptar, clave, identidad]);

  const recuperar = useCallback(async () => {
    try {
      if (actual.current) return;
      if (window.localStorage.getItem(clave) === null) {
        setOtraPestana(false);
        return;
      }
      await obtenerControl();
    } catch {
      setError("No fue posible leer el borrador local. Revisa el acceso al almacenamiento del navegador.");
    }
  }, [clave, obtenerControl]);

  useEffect(() => {
    void recuperar();
    function sincronizar(event: StorageEvent) {
      if (event.storageArea !== window.localStorage || event.key !== clave || control.current) return;
      if (event.newValue) void recuperar();
      else setOtraPestana(false);
    }
    window.addEventListener("storage", sincronizar);
    return () => window.removeEventListener("storage", sincronizar);
  }, [clave, recuperar]);

  const escribir = useCallback((siguiente: Borrador) => {
    if (!control.current) throw new Error("El borrador se está editando en otra pestaña.");
    try {
      window.localStorage.setItem(clave, JSON.stringify(siguiente));
      setErrorGuardado("");
    } catch {
      setErrorGuardado("El navegador no pudo guardar los últimos cambios. Conserva esta pestaña abierta y libera espacio para continuar.");
      throw new Error("No fue posible guardar el intento antes de enviarlo.");
    }
  }, [clave]);

  const guardarCampo = useCallback((campo: string, valor: unknown) => {
    if (!vigente.current || !actual.current || actual.current.id !== idBorrador) return;
    actual.current.campos[campo] = valor;
    try { escribir(actual.current); } catch { /* El valor sigue disponible en esta pestaña. */ }
  }, [escribir, idBorrador]);

  const guardarIntento = useCallback((intento: IntentoPedido | null) => {
    if (!actual.current || actual.current.id !== idBorrador) throw new Error("El borrador ya no está disponible.");
    const siguiente = { ...actual.current, intento };
    escribir(siguiente);
    actual.current = siguiente;
  }, [escribir, idBorrador]);

  const iniciarOperacion = useCallback(() => {
    if (!control.current || ocupado.current || !idBorrador || actual.current?.id !== idBorrador) {
      throw new Error("No fue posible iniciar la confirmación del borrador.");
    }
    ocupado.current = true;
    return () => {
      ocupado.current = false;
      if (!vigente.current || !actual.current) liberarControl();
    };
  }, [idBorrador, liberarControl]);

  const eliminar = useCallback(() => {
    if (!control.current) return false;
    try {
      window.localStorage.removeItem(clave);
    } catch {
      setErrorGuardado("No se pudo eliminar el borrador del almacenamiento local. Reintenta cuando el navegador permita acceder al almacenamiento.");
      return false;
    }
    actual.current = null;
    setBorrador(null);
    setAviso("");
    setErrorGuardado("");
    setBloqueado(false);
    return true;
  }, [clave]);

  const cargar = useCallback(async (origen: OrigenPedido) => {
    setAbierto(true);
    setCargando(true);
    setError("");
    setErrorCarga(null);
    setDestino("");
    const version = ++carga.current;
    try {
      await comprobarIdentidadBorrador(identidad);
      const precarga = await precargarPedido(origen);
      if (!vigente.current || version !== carga.current) return;
      const nuevo: Borrador = { esquema: 1, id: crypto.randomUUID(), origen, precarga, campos: {}, intento: null };
      escribir(nuevo);
      actual.current = nuevo;
      setAviso("");
      setBloqueado(false);
      setRestaurado(false);
      setPaso(precarga.paso);
      setBorrador(nuevo);
    } catch {
      if (!vigente.current || version !== carga.current) return;
      setErrorCarga(origen);
      if (origen.tipo === "nuevo" && origen.reciclar !== undefined) {
        setError("No fue posible precargar el pedido completo. Verifica su estado, que el cliente esté activo y que sus productos y promociones se puedan consultar.");
      } else {
        setError(origen.tipo === "promocion"
          ? "No fue posible cargar la versión seleccionada. Comprueba en Promociones que siga vigente y vuelve a elegirla."
          : "No fue posible abrir el asistente. Comprueba que el origen siga disponible y reintenta.");
      }
    } finally {
      if (vigente.current && version === carga.current) setCargando(false);
    }
  }, [escribir, identidad]);

  const abrirOrigen = useCallback(async (origen: OrigenPedido, desdeRuta = false) => {
    setError("");
    setErrorCarga(null);
    const listo = await obtenerControl();
    if (!vigente.current) return;
    setAbierto(true);
    if (!listo) {
      setErrorCarga(origen);
      return;
    }
    setDestino("");
    if (!actual.current) void cargar(origen);
    else if (!desdeRuta || JSON.stringify(actual.current.origen) !== JSON.stringify(origen)) {
      setConfirmacion({ tipo: "reemplazar", origen });
    }
  }, [cargar, obtenerControl]);

  useEffect(() => {
    if (!solicitud || ultimaEntrada.current === solicitud) return;
    ultimaEntrada.current = solicitud;
    consumir(solicitud);
    void abrirOrigen(solicitud.origen, solicitud.desdeRuta);
  }, [abrirOrigen, consumir, solicitud]);

  useLayoutEffect(() => {
    const modal = dialogo.current;
    if (abierto && modal && !modal.open) modal.showModal();
    if (!abierto && modal?.open) {
      modal.close();
      flotante.current?.focus({ preventScroll: true });
    }
  }, [abierto]);

  useLayoutEffect(() => {
    if (!abierto) return;
    if (confirmacion) focoContinuar.current?.focus();
    else if (focoFormulario.current?.isConnected) focoFormulario.current.focus({ preventScroll: true });
  }, [abierto, confirmacion]);

  const validarOrigen = useCallback(async (soloIdentidad = false) => {
    const guardado = actual.current;
    if (!guardado) throw new Error("El borrador ya no está disponible.");
    await comprobarIdentidadBorrador(identidad).catch(() => {
      throw new Error("Vuelve a iniciar sesión con la cuenta administradora que abrió este borrador.");
    });
    if (!soloIdentidad) {
      await validarOrigenPedido(guardado.origen, guardado.precarga);
      setAviso("");
    }
  }, [identidad]);

  useEffect(() => {
    if (!restaurado || !borrador) return;
    let vigente = true;
    const { campos, precarga } = borrador;
    const aceptacion = precarga.formulario.aceptacion;
    const precargaProductos = aceptacion ?? precarga.formulario.reciclado ?? precarga.formulario.solicitud;
    const clienteId = Object.hasOwn(campos, "cliente.id") ? campos["cliente.id"] as string | null
      : aceptacion?.entrega.clienteId ?? precarga.formulario.inicial?.cliente.id;
    const ubicacionId = (campos["cliente.ubicacion"] as string | undefined) ?? precargaProductos?.ubicacionId
      ?? (precarga.formulario.inicial?.ubicaciones.length === 1 ? precarga.formulario.inicial.ubicaciones[0].id : "");
    const seleccion = Object.hasOwn(campos, "cliente.seleccion")
      ? campos["cliente.seleccion"] as { ubicaciones: UbicacionBorrador[] } | null : precarga.formulario.inicial;
    const referenciaUbicacion = seleccion?.ubicaciones.find((ubicacion) => ubicacion.id === ubicacionId);
    const fecha = (campos["entrega.fecha"] as string | undefined) ?? precarga.formulario.solicitud?.fechaEntrega;
    const lineas = ubicacionId || aceptacion ? ((campos["productos.lineas"] as LineaPedidoBorrador[] | undefined) ?? precargaProductos?.lineas ?? [])
      .filter((linea) => !aceptacion?.entrega.lineas.some((item) => item.id === linea.presentacion.presentacionId))
      .map((linea) => ({ ...linea.presentacion, precioReferencia: linea.precioReferencia })) : [];
    const ubicacionHistorica = aceptacion && clienteId === aceptacion.entrega.clienteId && ubicacionId === aceptacion.ubicacionId;
    void Promise.all([
      validarOrigenPedido(borrador.origen, precarga),
      validarReferenciasPedido({ clienteId: ubicacionHistorica ? null : clienteId, ubicacionId: ubicacionHistorica ? null : ubicacionId,
        pedidoRecibidoId: aceptacion?.entrega.pedidoId, referenciaUbicacion, lineas, fecha: fecha === aceptacion?.entrega.fechaEntrega ? null : fecha }),
    ]).catch((motivo: unknown) => {
      if (vigente) setAviso(motivo instanceof Error ? motivo.message : "No se pudieron revalidar las referencias del borrador.");
    });
    return () => { vigente = false; };
  }, [borrador, restaurado]);

  function minimizar() {
    setConfirmacion(null);
    setAbierto(false);
  }

  function pedirCierre() {
    if (destino) {
      if (actual.current && !eliminar()) return;
      setDestino("");
      setAbierto(false);
      if (!ocupado.current) liberarControl();
    } else if (confirmacion) {
      setConfirmacion(null);
    } else if (actual.current) {
      setConfirmacion({ tipo: "cerrar" });
    } else {
      carga.current += 1;
      setCargando(false);
      setAbierto(false);
      liberarControl();
    }
  }

  function descartar() {
    if (actual.current?.intento || ocupado.current || cargando) return;
    const reemplazo = confirmacion?.tipo === "reemplazar" ? confirmacion.origen : null;
    if (reemplazo?.tipo === "promocion") {
      setConfirmacion(null);
      void cargar(reemplazo);
      return;
    }
    if (!eliminar()) return;
    setConfirmacion(null);
    if (reemplazo) void cargar(reemplazo);
    else {
      setAbierto(false);
      liberarControl();
    }
  }

  function completar(url: string) {
    setDestino(url);
    setConfirmacion(null);
    if (eliminar() && vigente.current) {
      if (dialogo.current?.open) {
        setDestino("");
        router.replace(url);
      } else router.refresh();
      minimizar();
    }
  }

  const pendiente = bloqueado || Boolean(actual.current?.intento);
  const mostrarFlotante = borrador || otraPestana || error || cargando || errorCarga || destino;
  const titulo = borrador?.precarga.titulo ?? "Asistente de pedidos";
  return <>
    {!abierto && mostrarFlotante ? <button ref={flotante} type="button"
      className="fixed bottom-4 right-4 z-[60] flex min-h-12 items-center gap-3 rounded-full bg-primary px-5 py-2 text-left text-primary-foreground shadow-xl outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:bottom-6 sm:right-6"
      onClick={() => {
        if (!actual.current) void recuperar();
        setAbierto(true);
      }}>
      <ClipboardList className="size-5 shrink-0" aria-hidden="true" />
      <span><span className="block text-sm font-semibold">{destino ? "Pedido confirmado" : borrador ? "Pedido en curso" : "Asistente de pedidos"}</span>
        {borrador && !destino ? <span className="block text-xs">Paso {paso + 1} de 5</span> : null}</span>
    </button> : null}
    <dialog ref={dialogo} aria-labelledby="asistente-pedido-titulo"
      className="m-auto max-h-[calc(100dvh-1rem)] w-[calc(100%_-_1rem)] max-w-6xl overflow-hidden rounded-2xl border border-border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm sm:max-h-[calc(100dvh-2.5rem)] sm:w-[calc(100%_-_2.5rem)]"
      onCancel={(event) => { event.preventDefault(); pedirCierre(); }}>
      <div className="flex max-h-[calc(100dvh-1rem)] flex-col sm:max-h-[calc(100dvh-2.5rem)]">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-primary/5 px-4 py-2 sm:px-6">
          <h2 id="asistente-pedido-titulo" className="flex items-center gap-2 font-semibold text-primary"><ClipboardList className="size-5 shrink-0" aria-hidden="true" />{titulo}</h2>
          <div className="flex shrink-0 gap-1">
            <button type="button" aria-label="Minimizar asistente" className={buttonVariants({ variant: "ghost", size: "icon-lg" })} onClick={minimizar}><Minus aria-hidden="true" className="size-5" /></button>
            <button type="button" aria-label="Cerrar asistente" className={buttonVariants({ variant: "ghost", size: "icon-lg" })} onClick={pedirCierre}><X aria-hidden="true" className="size-5" /></button>
          </div>
        </header>
        {confirmacion ? <section aria-labelledby="cancelar-pedido-titulo" className="space-y-4 overflow-y-auto p-4 sm:p-6">
          {confirmacion.tipo === "reemplazar" ? <p>Ya tienes un pedido en curso. Puedes restaurarlo o descartarlo para iniciar otro.</p> : null}
          <h3 id="cancelar-pedido-titulo" className="text-lg font-semibold">¿Quieres cancelar la creación de este pedido?</h3>
          <p className="text-sm text-muted-foreground">Cancelar descarta únicamente el borrador local. Los pedidos oficiales existentes se conservan.</p>
          {pendiente ? <p role="status" className="text-sm">Recupera el resultado de la confirmación pendiente antes de descartar el borrador.</p> : null}
          {errorGuardado ? <p role="alert" className="text-sm text-destructive">{errorGuardado}</p> : null}
          <div className="flex flex-wrap gap-3">
            <button ref={focoContinuar} type="button" className={buttonVariants()} onClick={() => setConfirmacion(null)}>{confirmacion.tipo === "reemplazar" ? "Restaurar pedido en curso" : "Continuar editando"}</button>
            <button type="button" className={buttonVariants({ variant: "destructive" })} disabled={pendiente || cargando} onClick={descartar}>Cancelar pedido</button>
          </div>
        </section> : null}
        <div hidden={Boolean(confirmacion)} onFocusCapture={(event) => {
          if (event.target instanceof HTMLElement) focoFormulario.current = event.target;
        }} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-4 sm:p-6">
          {cargando ? <p role="status">Cargando datos del pedido…</p> : null}
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
          {errorGuardado ? <p role="alert" className="text-sm text-destructive">{errorGuardado}</p> : null}
          {errorCarga ? <button type="button" className={buttonVariants({ variant: "secondary" })} onClick={() => void abrirOrigen(errorCarga)}>Reintentar carga</button> : null}
          {otraPestana ? <div className="space-y-3"><p role="status">El borrador está abierto en otra pestaña. Ciérrala para continuar aquí.</p>
            <button type="button" className={buttonVariants({ variant: "secondary" })} onClick={() => void recuperar()}>Recuperar borrador</button></div> : null}
          {aviso ? <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">{aviso}</p> : null}
          {destino ? <p role="status">Pedido confirmado. <a href={destino} className="underline" onClick={pedirCierre}>Ver detalle</a></p> : null}
          {borrador && !destino ? <div key={borrador.id} hidden={cargando}>
            {borrador.origen.tipo === "solicitud" ? <p className="mb-4 text-sm text-muted-foreground">Al confirmar, se crea el pedido y la solicitud queda abierta y sin vínculo.</p> : null}
            {borrador.precarga.avisos.map((aviso, indice) => <p key={indice} role="alert" className="mb-3 text-sm text-destructive">{aviso}</p>)}
            <OrderDraftContext.Provider value={{
              identidad, campos: borrador.campos, restaurado, guardarCampo, intento: borrador.intento, guardarIntento, validarOrigen, iniciarOperacion,
              reiniciarCampos: () => {
                if (!actual.current || actual.current.intento || ocupado.current) return false;
                const siguiente = { ...actual.current, campos: {} };
                try { escribir(siguiente); } catch { return false; }
                actual.current = siguiente;
                setBorrador(siguiente);
                setRestaurado(false);
                return true;
              },
            }}>
              <OrderWizard pasoInicial={borrador.precarga.paso} alCambiarPaso={setPaso} alBloquear={setBloqueado} alCompletar={completar} alSalir={minimizar}>
                <OrderCustomerSelection {...borrador.precarga.formulario} />
              </OrderWizard>
            </OrderDraftContext.Provider>
          </div> : null}
        </div>
      </div>
    </dialog>
  </>;
}
