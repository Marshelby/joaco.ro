"use client";

import { validarPromocionesGuardadas, type UbicacionBorrador } from "./order-draft-source";
import { useOrderDraft, useOrderDraftField } from "./order-draft-storage";
import { useOrderStep, useOrderWizard } from "@/components/admin/order-wizard";
import { normalizarCantidadAsistente, OrderQuantityInput } from "@/components/admin/order-quantity-input";
import { OrderDeliverySelection } from "@/components/admin/order-delivery-selection";
import { Trash2 } from "lucide-react";
import { CatalogImage } from "@/components/media/catalog-image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cargarCatalogoPedido, type cargarPedidoParaAceptar, type cargarPedidoParaReciclar, type EdicionPedidoRecibido } from "@/app/(admin)/admin/pedidos/nuevo/actions";
import { adjustCartQuantity, formatCartQuantity, getCartQuantityMinimum, isFractionalKgItem, isValidCartQuantity } from "@/lib/cart-quantity";
import { cotizarDespacho } from "@/lib/delivery-pricing";
import { formatCLP } from "@/lib/formatters";
import { buttonVariants } from "@/components/ui/button";

import { OrderPromotionGroup, OrderPromotionSelection } from "./order-promotion-selection";
import { ajustarPacksHistoricos } from "@/lib/admin/pedido-promociones-historicas";
import { OrderHistoricalPromotion } from "./order-historical-promotions";
import { MAX_UNIDADES_PROMOCION, importesPromocion, subtotalPromociones, type GrupoPromocionPedido } from "@/lib/admin/pedido-promociones";
import { IMPORTE_MAXIMO_PEDIDO, crearBorradorPrecios, leerAjusteTotalLinea, leerPrecioPedido, totalLineaPedido, type LineaPedidoBorrador } from "@/lib/admin/pedido-borrador";
type Presentacion = Awaited<ReturnType<typeof cargarCatalogoPedido>>[number];
type Linea = LineaPedidoBorrador & { totalManual: boolean };
const campo = "mt-2 min-h-11 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm";
const campoPrecio = "mt-1 min-h-9 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm";
const normalizar = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-CL");

function MiniaturaProducto({ ruta }: { ruta?: string }) {
  return <div className="relative size-10 shrink-0 overflow-hidden rounded-md border border-border bg-background">
    <CatalogImage image={ruta ? { src: ruta, alt: "", fit: "contain" } : undefined}
      fallback="package" sizes="40px" fallbackIconClassName="size-5 opacity-50 sm:size-5" />
  </div>;
}

type Aceptacion = Awaited<ReturnType<typeof cargarPedidoParaAceptar>>;
type Precarga = Pick<Aceptacion, "inicial" | "ubicacionId" | "lineas"> & { catalogo: Presentacion[] | null };

export function OrderProductSelection({ clienteId, ubicacionId, referenciaUbicacion, clienteNombre, ubicacionResumen, inicial, aceptacion, ubicacionModificada, referenciasEntrega, ubicacionValida, fechaSolicitada, promocionesIniciales, reciclado }: {
  promocionesIniciales?: GrupoPromocionPedido[];
  reciclado?: Awaited<ReturnType<typeof cargarPedidoParaReciclar>> | null;
  fechaSolicitada?: string;
  inicial?: Precarga | null;
  aceptacion?: Aceptacion;
  ubicacionModificada?: boolean;
  referenciasEntrega?: Pick<EdicionPedidoRecibido, "clienteId" | "ubicacionId">;
  ubicacionValida?: boolean;
  clienteId?: string;
  ubicacionId?: string;
  referenciaUbicacion?: UbicacionBorrador;
  clienteNombre?: string;
  ubicacionResumen?: string;
}) {
  const { restaurado } = useOrderDraft();
  const [catalogo, setCatalogo] = useState<{ clave: string; items: Presentacion[] } | null>(!restaurado && inicial?.catalogo ? { clave: inicial.inicial?.cliente.id && inicial.ubicacionId ? `${inicial.inicial.cliente.id}:${inicial.ubicacionId}` : "", items: inicial.catalogo } : null);
  const [lineas, setLineas] = useOrderDraftField<Linea[]>("productos.lineas", () => (inicial?.lineas ?? []).map((linea) => {
    const historica = aceptacion?.entrega.lineas.find((item) => item.id === linea.presentacion.presentacionId);
    return {
      ...linea,
      totalManual: Boolean(linea.motivoAjuste.trim() || (historica && historica.totalFinal !== historica.totalOriginal)),
    };
  }));
  const [promociones, setPromociones] = useOrderDraftField<GrupoPromocionPedido[]>("productos.promociones", promocionesIniciales ?? []);
  const [packsHistoricos, setPacksHistoricos] = useOrderDraftField<Record<string, string | null>>("productos.packsHistoricos", {});
  const historicas = aceptacion?.entrega.promociones ?? [];
  const seleccionHistorica = historicas.flatMap((grupo) => {
    const valor = packsHistoricos[grupo.id];
    return valor === null ? [] : [{ grupo, valor: valor ?? String(grupo.unidades) }];
  });
  const promocionesModificadas = promociones.length > 0 || seleccionHistorica.length !== historicas.length
    || seleccionHistorica.some(({ grupo, valor }) => !/^\d+$/.test(valor) || Number(valor) !== grupo.unidades);
  const historicasEditadas = seleccionHistorica.map(({ grupo, valor }) =>
    ajustarPacksHistoricos(grupo, /^\d+$/.test(valor) ? Number(valor) : NaN));
  const historicasValidas = historicasEditadas.every((grupo) => grupo !== null);
  const vistaHistoricas = historicasEditadas.filter((grupo) => grupo !== null);
  const [mostrarPromociones, setMostrarPromociones] = useState(Boolean(promociones.length));
  const [erroresPromociones, setErroresPromociones] = useState<Record<string, string>>({});
  const [gruposSinValidar, setGruposSinValidar] = useState<string[]>([]);
  const validarAlAbrir = useRef(promociones);
  const validarIniciales = restaurado || Boolean(promocionesIniciales?.length);
  const [validandoPromociones, setValidandoPromociones] = useState(validarIniciales && promociones.length > 0);
  const [reemplazoId, setReemplazoId] = useState<string | null>(null);
  const [revisionPromociones, setRevisionPromociones] = useState(0);
  const cantidadLineas = lineas.length + promociones.length + seleccionHistorica.length;
  const cantidadLineasActual = useRef(cantidadLineas);
  useLayoutEffect(() => { cantidadLineasActual.current = cantidadLineas; }, [cantidadLineas]);

  useEffect(() => {
    const grupos = validarAlAbrir.current;
    if (!(validarIniciales || revisionPromociones) || !grupos.length) {
      setValidandoPromociones(false);
      return;
    }
    let vigente = true;
    setValidandoPromociones(true);
    setGruposSinValidar([]);
    validarPromocionesGuardadas(grupos).then((errores) => {
      if (vigente) setErroresPromociones(Object.fromEntries(errores.map(({ id, mensaje }) => [id, mensaje])));
    }).catch(() => {
      if (vigente) setGruposSinValidar(grupos.map((grupo) => grupo.id));
    }).finally(() => {
      if (vigente) setValidandoPromociones(false);
    });
    return () => { vigente = false; };
  }, [validarIniciales, revisionPromociones]);

  const [busqueda, setBusqueda] = useOrderDraftField("productos.busqueda", "");
  const [productoId, setProductoId] = useOrderDraftField("productos.productoId", "");
  const [presentacionId, setPresentacionId] = useOrderDraftField("productos.presentacionId", "");
  const [cantidad, setCantidad] = useOrderDraftField("productos.cantidad", "");
  const [resultadoAgregar, setResultadoAgregar] = useState<{ tipo: "exito" | "error"; mensaje: string } | null>(null);
  const incorporando = useRef(false);
  const buscador = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [intento, setIntento] = useState(0);
  const clave = clienteId && ubicacionId ? `${clienteId}:${ubicacionId}` : "";

  const { activo } = useOrderWizard();
  const incluyeNuevas = aceptacion && lineas.some((linea) =>
    !aceptacion.entrega.lineas.some((item) => item.id === linea.presentacion.presentacionId));
  const cargarCatalogo = !aceptacion || activo === 1 || activo === 2 || Boolean(incluyeNuevas);
  const catalogoLeido = useRef<{ clave: string; intento: number } | null>(null);
  const precarga = useRef(!restaurado && Boolean(inicial?.catalogo));
  const ajustarReferenciasSolicitadas = useRef(!restaurado && Boolean(fechaSolicitada));
  const claveInicial = inicial?.inicial?.cliente.id && inicial.ubicacionId ? `${inicial.inicial?.cliente.id}:${inicial.ubicacionId}` : "";

  useEffect(() => { incorporando.current = false; }, [lineas]);

  useEffect(() => {
    if (!productoId) buscador.current?.focus();
  }, [productoId]);

  useEffect(() => {
    if (!cargarCatalogo) return;
    if (aceptacion && catalogoLeido.current?.clave === clave && catalogoLeido.current.intento === intento) return;
    if (inicial?.catalogo && clave === claveInicial && intento === 0 && precarga.current) return;
    precarga.current = false;
    let vigente = true;
    catalogoLeido.current = null;
    setCatalogo(null);
    setError("");
    setResultadoAgregar(null);
    if ((!clienteId || !ubicacionId) && !aceptacion) return;
    cargarCatalogoPedido(clienteId, ubicacionId, aceptacion?.entrega.pedidoId).then((items) => {
      if (vigente) {
        catalogoLeido.current = { clave, intento };
        if (ajustarReferenciasSolicitadas.current) {
          ajustarReferenciasSolicitadas.current = false;
          setLineas((previas) => previas.map((linea) => {
            const actual = items.find((item) => item.presentacionId === linea.presentacion.presentacionId && item.productoId === linea.presentacion.productoId);
            return actual ? { ...linea, presentacion: actual, precioReferencia: actual.precioFinalReferencia } : linea;
          }));
        }
        setCatalogo({ clave, items });
        setError("");
      }
    }).catch(() => {
      if (vigente) { setCatalogo(null); setError("No fue posible cargar el catálogo vigente. Intenta nuevamente."); }
    });
    return () => { vigente = false; };
  }, [clienteId, ubicacionId, intento, inicial, clave, claveInicial, aceptacion, cargarCatalogo, setLineas]);

  const listo = Boolean((clave || aceptacion) && catalogo?.clave === clave);
  const items = listo ? catalogo!.items : [];
  const productos = items.filter((item, indice) => items.findIndex((otro) => otro.productoId === item.productoId) === indice)
    .filter((item) => normalizar(item.nombre).includes(normalizar(busqueda.trim())));
  const presentaciones = items.filter((item) => item.productoId === productoId);
  const elegida = presentaciones.find((item) => item.presentacionId === presentacionId);
  const cantidadNueva = normalizarCantidadAsistente(cantidad);
  const resueltas = lineas.map((linea) => {
    const cantidadNormalizada = normalizarCantidadAsistente(linea.cantidad);
    const historica = aceptacion?.entrega.lineas.find((item) => item.id === linea.presentacion.presentacionId);
    const actual = historica ? linea.presentacion : items.find((item) => item.presentacionId === linea.presentacion.presentacionId && item.productoId === linea.presentacion.productoId);
    const mismaCantidad = historica && cantidadNormalizada.trim() !== "" && Number(cantidadNormalizada) === historica.cantidad;
    const conservada = mismaCantidad && /^\d+$/.test(linea.totalFinal) && Number(linea.totalFinal) === historica.totalFinal
      && linea.motivoAjuste.trim() === (historica.motivoAjuste ?? "").trim();
    const formatoCantidad = historica ? {
      unidad: historica.fraccionable ? "KG" : "UN",
      cantidadPresentacion: 1,
      presentacionNombre: "",
    } : actual;
    const itemCantidad = actual && formatoCantidad ? { ...actual, ...formatoCantidad } : undefined;
    // Las líneas recibidas intactas conservan la referencia histórica, incluida su auditoría.
    const totalOriginal = conservada ? historica.totalOriginal
      : itemCantidad ? totalLineaPedido(itemCantidad, cantidadNormalizada, itemCantidad.precioFinalReferencia) : null;
    const referenciaDesactualizada = Boolean(!historica && actual
      && (linea.precioReferencia !== actual.precioFinalReferencia || linea.presentacion.unidad !== actual.unidad
        || linea.presentacion.cantidadPresentacion !== actual.cantidadPresentacion));
    return { ...linea, actual, historica, conservada, totalOriginal, itemCantidad, cantidadNormalizada, referenciaDesactualizada };
  });
  const valida = (linea: typeof resueltas[number]) => linea.totalOriginal !== null;
  const importeNuevas = subtotalPromociones(promociones, IMPORTE_MAXIMO_PEDIDO);
  const importeHistoricas = vistaHistoricas.reduce((total, grupo) =>
    total + grupo.componentes.reduce((subtotal, item) => subtotal + item.totalLinea, 0), 0);
  const importePromociones = historicasValidas && importeNuevas !== null
    && Number.isSafeInteger(importeHistoricas + importeNuevas)
    && importeHistoricas + importeNuevas <= IMPORTE_MAXIMO_PEDIDO ? importeHistoricas + importeNuevas : null;
  const errorValidacion = promociones.some((grupo) => gruposSinValidar.includes(grupo.id));
  const promocionesVigentes = !promociones.length || (!validandoPromociones && !errorValidacion
    && promociones.every((grupo) => !erroresPromociones[grupo.id]));
  const validas = (aceptacion ? ubicacionValida : ubicacionValida && (!lineas.length || listo))
    && cantidadLineas > 0 && cantidadLineas <= 100 && resueltas.every(valida)
    && promocionesVigentes && importePromociones !== null;
  const subtotal = resueltas.reduce((total, linea) => total + (linea.totalOriginal ?? 0), importePromociones ?? 0);
  const subtotalReferenciaValido = validas && Number.isSafeInteger(subtotal);
  const duplicada = lineas.some((linea) => linea.presentacion.presentacionId === presentacionId
    || aceptacion?.entrega.lineas.some((item) => item.id === linea.presentacion.presentacionId && item.presentacionId === presentacionId));
  const puedeAgregar = listo && elegida && !duplicada && cantidadLineas < 100
    && totalLineaPedido(elegida, cantidadNueva, elegida.precioFinalReferencia) !== null;

  const totalesAplicados = resueltas.map((linea) => linea.actual ? leerPrecioPedido(linea.totalFinal) : null);
  const sumaAplicada = totalesAplicados.reduce<number>((total, importe) => total + (importe ?? 0), importePromociones ?? 0);
  const subtotalAplicado = validas && totalesAplicados.every((total) => total !== null)
    && sumaAplicada <= IMPORTE_MAXIMO_PEDIDO ? sumaAplicada : null;
  const borrador = !aceptacion && validas && resueltas.every((linea) => !linea.referenciaDesactualizada)
    ? crearBorradorPrecios(clienteId!, ubicacionId!, resueltas.map((linea) => ({ ...linea, cantidad: linea.cantidadNormalizada })), items, promociones)
    : null;

  const lineasEditadas = aceptacion ? resueltas.map((linea): EdicionPedidoRecibido["lineas"][number] | null => {
    if (linea.historica && linea.conservada) return { itemId: linea.historica.id };
    const ajuste = leerAjusteTotalLinea(linea, linea.totalOriginal);
    if (!ajuste || ajuste.totalOriginal > IMPORTE_MAXIMO_PEDIDO || !linea.actual || linea.historica?.protegida
      || linea.referenciaDesactualizada || linea.precioReferencia !== linea.actual.precioFinalReferencia) return null;
    return {
      itemId: linea.historica?.id ?? null,
      productoId: linea.historica ? linea.historica.productoId : linea.actual.productoId,
      presentacionId: linea.historica ? linea.historica.presentacionId : linea.actual.presentacionId,
      cantidad: Number(linea.cantidadNormalizada), precioReferencia: linea.precioReferencia, ...ajuste,
    };
  }) : [];
  const lineasModificadas = aceptacion && (resueltas.length !== aceptacion.lineas.length || resueltas.some((linea) => !linea.conservada));
  const subtotalEdicion = subtotalAplicado;
  const edicion = aceptacion && referenciasEntrega && subtotalEdicion !== null && lineasEditadas.every((linea) => linea !== null)
    ? {
      ...referenciasEntrega, clienteNombre: clienteNombre ?? null, ubicacionResumen: ubicacionResumen ?? null,
      lineas: lineasEditadas, subtotal: subtotalEdicion,
      ...(promocionesModificadas ? {
        promociones: [
          ...vistaHistoricas.map((grupo) => ({ grupoId: grupo.id, promocionVersionId: grupo.versionId, unidades: grupo.unidades })),
          ...promociones.map((grupo) => ({ grupoId: null, promocionVersionId: grupo.promocionVersionId, unidades: grupo.unidades })),
        ],
      } : {}),
    } : null;
  const despacho = subtotalEdicion === aceptacion?.entrega.subtotal
    ? aceptacion?.entrega.costoEntrega ?? 0 : cotizarDespacho(subtotalEdicion ?? 0).costoEntrega;

  function agregarLinea() {
    if (incorporando.current) return;
    if (!puedeAgregar || !elegida) {
      setResultadoAgregar({ tipo: "error", mensaje: duplicada
        ? "Esta presentación ya está agregada. Modifica su cantidad en la línea existente."
        : "No fue posible agregar el producto. Revisa la presentación, la cantidad y la disponibilidad del catálogo." });
      return;
    }

    incorporando.current = true;
    setLineas((previas) => previas.some((linea) => linea.presentacion.presentacionId === elegida.presentacionId)
      ? previas
      : [...previas, { presentacion: elegida, cantidad, precioReferencia: elegida.precioFinalReferencia, totalFinal: String(totalLineaPedido(elegida, cantidadNueva, elegida.precioFinalReferencia)), motivoAjuste: "", totalManual: false }]);
    setResultadoAgregar({ tipo: "exito", mensaje: `Producto agregado correctamente: ${elegida.nombre} · ${elegida.presentacionNombre}.` });
    setProductoId("");
    setPresentacionId("");
    setCantidad("");
    setBusqueda("");
  }

  function agregarPromocion(grupo: GrupoPromocionPedido) {
    if (cantidadLineasActual.current >= 100) return false;
    cantidadLineasActual.current += 1;
    setPromociones((previas) => [...previas, grupo]);
    return true;
  }

  useOrderStep(1, Boolean(subtotalReferenciaValido),
    !promocionesVigentes ? "Revisa las promociones guardadas para continuar."
      : !aceptacion && lineas.length && !listo ? (error || "Espera la validación del catálogo de productos.")
        : "Agrega productos o promociones y revisa las cantidades e importes del pedido.");
  useOrderStep(2, Boolean(borrador || edicion),
    !aceptacion && sumaAplicada > IMPORTE_MAXIMO_PEDIDO ? "El subtotal supera el máximo admitido. Ajusta cantidades o precios."
      : "Revisa los precios en CLP y completa el motivo de cada ajuste antes de continuar.");

  const enPrecios = activo === 2;
  const seccion = enPrecios ? "precios" : "productos";
  const controlesProductos = <>
    {!clave && !aceptacion ? <p role="status" className="mt-4 text-sm">Selecciona un cliente y una ubicación comercial válidos para continuar. Las líneas del borrador se conservan.</p> : !listo && !error ? <p role="status" className="mt-4 text-sm">Cargando catálogo vigente…</p> : null}
    {error && (clave || aceptacion) ? <p role="alert" className="mt-4 text-sm text-destructive">{error} <button type="button" className="underline" onClick={() => { setError(""); setIntento((valor) => valor + 1); }}>Reintentar</button></p> : null}
    {listo ? <button type="button" className="mt-4 text-sm underline" onClick={() => setIntento((valor) => valor + 1)}>Actualizar catálogo</button> : null}
    {listo && !items.length ? <p role="status" className="mt-4 text-sm">No hay presentaciones disponibles con precio vigente.</p> : null}
    <fieldset disabled={!listo} className="min-w-0 space-y-3">
      <legend className="sr-only">Agregar productos al borrador administrativo</legend>
      <div hidden={Boolean(elegida)} className="space-y-4">
        <label className="block text-sm font-medium">Buscar producto por nombre<input ref={buscador} className={campo} value={busqueda} onChange={(event) => setBusqueda(event.target.value)} /></label>
        {listo && items.length > 0 && !productos.length ? <p role="status" className="text-sm">No hay productos que coincidan con la búsqueda.</p> : null}
        <div className="grid max-h-64 grid-cols-[repeat(auto-fill,minmax(min(100%,max(7rem,calc((100%_-_3.5rem)/8))),1fr))] gap-2 overflow-y-auto overscroll-contain rounded-lg border border-border bg-muted/30 p-2" role="group" aria-label="Productos disponibles" tabIndex={0}>
          {productos.map((item) => {
            const seleccionada = item.productoId === productoId && Boolean(elegida);
            const presentacion = seleccionada && elegida ? elegida : item;
            return <button key={item.productoId} type="button" aria-pressed={seleccionada}
              className={`flex min-w-0 flex-col items-start gap-1 rounded-md border border-border bg-card p-2 text-left text-xs transition-colors hover:border-primary/40 focus-visible:outline-2 focus-visible:outline-ring ${seleccionada ? "bg-primary/10" : "hover:bg-muted"}`}
              onClick={() => {
                if (seleccionada) return;
                setResultadoAgregar(null);
                setProductoId(item.productoId);
                setPresentacionId(item.presentacionId);
                setCantidad(String(getCartQuantityMinimum(item)));
              }}>
              <MiniaturaProducto ruta={presentacion.rutaImagen} />
              <span className="font-semibold [overflow-wrap:anywhere]">{item.nombre}</span>
              <span className="text-muted-foreground [overflow-wrap:anywhere]">{presentacion.presentacionNombre}</span>
              <span className="mt-auto pt-1 font-semibold tabular-nums text-primary">{formatCLP(presentacion.precioFinalReferencia)}</span>
            </button>;
          })}
        </div>
      </div>
      {elegida ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-primary/5 p-3 text-sm">
        <MiniaturaProducto ruta={elegida.rutaImagen} />
        <div className="min-w-0 flex-1 break-words">
          <p className="font-semibold">{elegida.nombre}</p>
          <p className="mt-1 text-muted-foreground">{elegida.presentacionNombre} · {elegida.cantidadPresentacion} {elegida.unidad} · {formatCLP(elegida.precioFinalReferencia)}</p>
        </div>
        <button type="button" className={buttonVariants({ variant: "outline" })} onClick={() => {
          setProductoId("");
          setPresentacionId("");
          setCantidad("");
          setResultadoAgregar(null);
        }}>Cambiar producto</button>
      </div> : null}
      {presentaciones.length > 1 ? <label className="block text-sm font-medium">Presentación de {elegida?.nombre}<select className={`${campo} sm:max-w-sm`} value={elegida?.presentacionId ?? ""} onChange={(event) => {
        const siguiente = presentaciones.find((item) => item.presentacionId === event.target.value);
        if (!siguiente) return;
        setPresentacionId(siguiente.presentacionId);
        setCantidad(String(getCartQuantityMinimum(siguiente)));
      }}>
        {presentaciones.map((item) => <option key={item.presentacionId} value={item.presentacionId}>{item.presentacionNombre} · {item.cantidadPresentacion} {item.unidad} · {formatCLP(item.precioFinalReferencia)}</option>)}
      </select></label> : null}
      {elegida ? <>
        <p className="text-sm">Precio de venta vigente: {formatCLP(elegida.precioFinalReferencia)}. {isFractionalKgItem(elegida) ? "De 0,1 a 10 kg, con hasta tres decimales." : "Cantidad entera de presentaciones."}</p>
        <div className="flex flex-wrap items-end gap-2">
          <button type="button" className={buttonVariants({ variant: "outline", size: "icon" })} aria-label={`Disminuir cantidad de ${elegida.nombre}`} disabled={!isValidCartQuantity(elegida, adjustCartQuantity(elegida, Number(cantidadNueva), -1))} onClick={() => setCantidad(String(adjustCartQuantity(elegida, Number(cantidadNueva), -1)))}>−</button>
          <label className="block text-sm font-medium">Cantidad {isFractionalKgItem(elegida) ? "(kg)" : "(presentaciones)"}<input type="text" inputMode={isFractionalKgItem(elegida) ? "decimal" : "numeric"} className={`${campo} max-w-32 ${isFractionalKgItem(elegida) ? "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" : ""}`} value={cantidad} onChange={(event) => setCantidad(event.target.value)} /></label>
          <button type="button" className={buttonVariants({ variant: "outline", size: "icon" })} aria-label={`Aumentar cantidad de ${elegida.nombre}`} disabled={!isValidCartQuantity(elegida, adjustCartQuantity(elegida, Number(cantidadNueva), 1))} onClick={() => setCantidad(String(adjustCartQuantity(elegida, Number(cantidadNueva), 1)))}>+</button>
          <span className="pb-3 text-sm" aria-live="polite">{isValidCartQuantity(elegida, Number(cantidadNueva)) ? formatCartQuantity(elegida, Number(cantidadNueva)) : "Cantidad pendiente"}</span>
        </div>
        <p className="text-sm" aria-live="polite">Subtotal: {totalLineaPedido(elegida, cantidadNueva, elegida.precioFinalReferencia) !== null ? formatCLP(totalLineaPedido(elegida, cantidadNueva, elegida.precioFinalReferencia)!) : "Pendiente"}</p>
        {!isValidCartQuantity(elegida, Number(cantidadNueva)) ? <p role="alert" className="text-sm text-destructive">Ingresa una cantidad válida para esta presentación.</p> : null}
        {isValidCartQuantity(elegida, Number(cantidadNueva)) && totalLineaPedido(elegida, cantidadNueva, elegida.precioFinalReferencia) === null ? <p role="alert" className="text-sm text-destructive">No se puede agregar la línea: el importe está fuera de rango. Revisa la cantidad; tu selección se conserva.</p> : null}
      </> : null}
      {duplicada ? <p role="status" className="text-sm">Esta presentación ya está agregada. Modifica su cantidad en la línea existente.</p> : null}
      {elegida ? <button type="button" className={buttonVariants({ variant: "secondary" })} disabled={!puedeAgregar} onClick={agregarLinea}>Agregar producto</button> : null}
      {resultadoAgregar ? <p role={resultadoAgregar.tipo === "error" ? "alert" : "status"} className={`text-sm ${resultadoAgregar.tipo === "error" ? "text-destructive" : "text-muted-foreground"}`}>{resultadoAgregar.mensaje}</p> : null}
    </fieldset>
  </>;

  return <>
    <section hidden={activo !== 1 && activo !== 2} id={seccion} aria-labelledby={`${seccion}-titulo`}
      className="space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4">
      <h2 tabIndex={-1} id={`${seccion}-titulo`} className="text-xl font-semibold">
        {enPrecios ? "3. Precios" : "2. Productos y cantidades"}
      </h2>
      {!cantidadLineas ? <p className="text-sm text-muted-foreground">Agrega un producto o una promoción.</p> : null}
      {seleccionHistorica.length ? <ul aria-label="Promociones del pedido recibido" className="space-y-2">
        {seleccionHistorica.map(({ grupo, valor }, indice) => <li key={grupo.id} className="space-y-2">
          <OrderHistoricalPromotion promocion={historicasEditadas[indice] ?? grupo} />
          {activo === 1 ? <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs">
              <span className="block">Packs de {grupo.nombre}</span>
              <input type="number" min={1} max={MAX_UNIDADES_PROMOCION} step={1} value={valor}
                aria-invalid={historicasEditadas[indice] === null}
                className={campoPrecio}
                onChange={(event) => {
                  const unidades = event.target.value;
                  setPacksHistoricos((previos) => ({ ...previos, [grupo.id]: unidades }));
                }} />
            </label>
            <button type="button" className={buttonVariants({ variant: "ghost", size: "sm" })}
              onClick={() => setPacksHistoricos((previos) => ({ ...previos, [grupo.id]: null }))}>
              Quitar {grupo.nombre}
            </button>
          </div> : null}
          {historicasEditadas[indice] === null ? <p className="text-xs text-destructive">Revisa la cantidad y el importe de los packs.</p> : null}
        </li>)}
      </ul> : null}
      {activo === 1 ? historicas.filter((grupo) => packsHistoricos[grupo.id] === null).map((grupo) =>
        <button key={grupo.id} type="button" className={buttonVariants({ variant: "outline", size: "sm" })}
          disabled={cantidadLineas >= 100}
          onClick={() => setPacksHistoricos((previos) => ({ ...previos, [grupo.id]: String(grupo.unidades) }))}>
          Restablecer {grupo.nombre}
        </button>
      ) : null}
      {promociones.length ? <div className="space-y-2">
        {validandoPromociones ? <p role="status" className="text-xs">Verificando promociones guardadas…</p> : null}
        {errorValidacion ? <p role="alert" className="text-sm text-destructive">No se pudieron verificar las promociones guardadas.</p> : null}
        {(activo === 1 || errorValidacion) && !validandoPromociones ? <button type="button" className="text-xs text-primary underline" onClick={() => {
          validarAlAbrir.current = promociones;
          setRevisionPromociones((valor) => valor + 1);
        }}>{errorValidacion ? "Reintentar validación" : "Verificar promociones del pedido"}</button> : null}
        {importePromociones === null ? <p role="alert" className="text-sm text-destructive">Las promociones superan el límite de importe o cantidad. Reduce las unidades o quita un grupo.</p> : null}
        <ul aria-label="Grupos promocionales" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] items-start gap-2">
          {promociones.map((grupo) => {
            const anterior = reciclado?.importesPromocionales?.[grupo.id];
            const errorGrupo = erroresPromociones[grupo.id];
            const diferencia = anterior ? importesPromocion(grupo).subtotal - BigInt(anterior.subtotal) : BigInt(0);
            return <li key={grupo.id} className="space-y-2">
              <OrderPromotionGroup grupo={grupo}
                precioHistorico={Boolean(anterior && (errorGrupo || validandoPromociones || gruposSinValidar.includes(grupo.id)))}
                error={errorGrupo ? `${errorGrupo} ${anterior ? "Elige una versión vigente o retira este grupo para continuar." : "Quita este grupo y vuelve a elegir una oferta vigente si corresponde."}` : undefined}
                cambiarUnidades={errorGrupo ? undefined : (unidades) => setPromociones((previas) => previas.map((item) => item.id === grupo.id ? { ...item, unidades } : item))}
                eliminar={() => {
                  setPromociones((previas) => previas.filter((item) => item.id !== grupo.id));
                  if (reemplazoId === grupo.id) setReemplazoId(null);
                }}
              />
              {anterior ? <p className="text-xs text-muted-foreground">
                Pedido original · Versión {anterior.numeroVersion} · {anterior.unidades} packs · {formatCLP(BigInt(anterior.precio))} por pack · {formatCLP(BigInt(anterior.subtotal))} subtotal
                {!errorGrupo && !validandoPromociones && !gruposSinValidar.includes(grupo.id) && diferencia !== BigInt(0) ? <> · Diferencia de subtotal {diferencia > BigInt(0) ? "+" : ""}{formatCLP(diferencia)}</> : null}
              </p> : null}
              {anterior && activo === 1 && errorGrupo && !validandoPromociones ? <>
                <button type="button" className={buttonVariants({ variant: "outline", size: "sm" })}
                  aria-expanded={reemplazoId === grupo.id}
                  onClick={() => setReemplazoId(reemplazoId === grupo.id ? null : grupo.id)}>
                  {reemplazoId === grupo.id ? "Cerrar selección" : "Sustituir por una versión vigente"}
                </button>
                {reemplazoId === grupo.id ? <OrderPromotionSelection limite={false} unidadesSustitucion={grupo.unidades}
                  alAgregar={(ficha) => {
                    setPromociones((previas) => previas.map((item) => item.id === grupo.id ? { ...ficha, id: grupo.id } : item));
                    setErroresPromociones((previos) => ({ ...previos, [grupo.id]: "" }));
                    setGruposSinValidar((previos) => previos.filter((id) => id !== grupo.id));
                    setReemplazoId(null);
                    return true;
                  }} /> : null}
              </> : null}
            </li>;
          })}
        </ul>
        {enPrecios ? <p className="text-xs text-muted-foreground">Cada pack conserva el precio de su versión publicada.</p> : null}
      </div> : null}
      <ul aria-label="Líneas del pedido" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,21rem),1fr))] items-start gap-2 empty:hidden">
        {resueltas.map((linea) => {
          const item = linea.actual ?? linea.presentacion;
          const id = item.presentacionId;
          const cantidadItem = linea.itemCantidad ?? item;
          const fraccionable = isFractionalKgItem(cantidadItem);
          const precio = leerPrecioPedido(linea.totalFinal);
          const original = linea.totalOriginal;
          const ajustada = precio !== null && original !== null && precio !== original;
          const total = original === null ? null : precio;
          const anterior = reciclado?.importesNormales?.[id];
          const diferencia = anterior && total !== null ? total - anterior.total : 0;

          return <li key={id} className="min-w-0 rounded-lg border border-border bg-muted/30 p-2.5 text-sm">
            <div className="flex flex-wrap items-start gap-2">
              <MiniaturaProducto ruta={item.rutaImagen ?? linea.presentacion.rutaImagen} />
              <div className="min-w-20 flex-1 break-words">
                <p className="font-semibold leading-tight">{item.nombre}</p>
                <p className="text-xs text-muted-foreground">{item.presentacionNombre} · {item.cantidadPresentacion || ""} {item.unidad}</p>
                <p className="mt-1 text-xs text-muted-foreground">{linea.historica ? `Precio unitario guardado: ${formatCLP(item.precioFinalReferencia)}` : linea.actual ? `Precio vigente: ${formatCLP(item.precioFinalReferencia)}` : "Pendiente de validar disponibilidad y precio vigente."}</p>
                <p className="mt-0.5 text-xs font-semibold tabular-nums">Total de referencia: {original !== null ? formatCLP(original) : "Pendiente"}</p>
                {anterior ? <p className="text-xs text-muted-foreground">
                  Pedido original · Cantidad {anterior.cantidad} · {formatCLP(anterior.precio)} unitario · {formatCLP(anterior.total)} total
                  {diferencia ? <> · Diferencia de total {diferencia > 0 ? "+" : ""}{formatCLP(diferencia)}</> : null}
                </p> : null}
              </div>
              <div className="ml-auto flex shrink-0 items-start gap-1">
                <div>
                  <OrderQuantityInput item={cantidadItem} compact conservarEntrada
                    label={`Cantidad de ${item.nombre} en ${fraccionable ? "kg" : "presentaciones"}`}
                    disabled={(!listo && !linea.historica) || linea.historica?.protegida}
                    className="h-8 w-14 rounded-md border border-border bg-background px-1 text-center text-sm tabular-nums"
                    value={linea.cantidad} onValueChange={(valor) => {
                      setLineas((previas) => previas.map((previa) => {
                        if (previa.presentacion.presentacionId !== id || valor === previa.cantidad) return previa;
                        const referencia = totalLineaPedido(linea.referenciaDesactualizada ? previa.presentacion : cantidadItem, normalizarCantidadAsistente(valor), previa.precioReferencia);
                        return {
                          ...previa, cantidad: valor,
                          totalFinal: previa.totalManual ? previa.totalFinal : String(referencia ?? ""),
                        };
                      }));
                    }} />
                  <p className="mt-1 text-center text-xs text-muted-foreground">{fraccionable ? "kg · hasta 3 decimales" : "presentaciones"}</p>
                </div>
                <button type="button" disabled={linea.historica?.protegida}
                  aria-label={`Eliminar línea de ${item.nombre} · ${item.presentacionNombre}`}
                  className={`${buttonVariants({ variant: "ghost", size: "icon" })} text-muted-foreground hover:text-destructive`} onClick={() => {
                    setLineas((previas) => previas.filter((previa) => previa.presentacion.presentacionId !== id));
                    setResultadoAgregar(null);
                  }}>
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            </div>
            {(listo || linea.historica) && !valida(linea) ? <p role="alert" className="mt-2 text-destructive">{!linea.actual ? "Esta presentación ya no está disponible. Elimina la línea para continuar." : "Cantidad inválida para esta presentación o importe fuera de rango."}</p> : null}
            {enPrecios ? <fieldset aria-label={`Ajuste de precio de ${item.nombre} · ${item.presentacionNombre}`}
              disabled={!linea.actual || linea.historica?.protegida || Boolean(linea.historica && linea.precioReferencia === 0)}
              className="mt-2 min-w-0 border-t border-border pt-2 text-xs">
              {linea.historica?.protegida ? <p>Esta línea tiene historial vinculado y conserva sus importes y cantidad.</p>
                : linea.historica && linea.precioReferencia === 0 ? <p>La referencia histórica de esta línea es cero.</p> : null}
              <label className="mt-2 block font-medium">Precio total final (CLP)<input type="text" inputMode="numeric" className={campoPrecio} value={linea.totalFinal} onChange={(event) => {
                const valor = event.target.value;
                setLineas((previas) => previas.map((previa) => previa.presentacion.presentacionId === id ? { ...previa, totalFinal: valor, totalManual: true } : previa));
              }} /></label>
              {linea.referenciaDesactualizada && linea.actual ? <div className="mt-2 space-y-1">
                <p role="alert" className="text-destructive">Cambió el precio o la presentación de referencia. Referencia guardada: {formatCLP(linea.precioReferencia)}.</p>
                <button type="button" className="text-primary underline underline-offset-2" onClick={() => {
                  const actual = linea.actual;
                  if (!actual) return;
                  setLineas((previas) => previas.map((previa) => previa.presentacion.presentacionId !== id ? previa : {
                    ...previa, presentacion: actual, precioReferencia: actual.precioFinalReferencia,
                    totalFinal: previa.totalManual ? previa.totalFinal : String(totalLineaPedido(actual, linea.cantidadNormalizada, actual.precioFinalReferencia) ?? ""),
                  }));
                }}>Actualizar referencia y conservar ajuste</button>
              </div> : null}
              {precio === null ? <p role="alert" className="mt-2 text-destructive">Ingresa un precio en CLP enteros, mayor o igual a cero y dentro del rango seguro.</p> : null}
              <p className="mt-2">Diferencia de total: {precio === null || original === null ? "Pendiente" : `${precio > original ? "+" : ""}${formatCLP(precio - original)}`}</p>
              {ajustada ? <label className="mt-2 block font-medium">Motivo del ajuste (obligatorio)<textarea maxLength={1000} required className={campoPrecio} value={linea.motivoAjuste} onChange={(event) => {
                const valor = event.target.value;
                setLineas((previas) => previas.map((previa) => previa.presentacion.presentacionId === id ? { ...previa, motivoAjuste: valor } : previa));
              }} />{!linea.motivoAjuste.trim() ? <span role="alert" className="text-destructive">Justifica el cambio de precio para continuar.</span> : null}</label> : null}
              <button type="button" className="mt-2 text-primary underline underline-offset-2" onClick={() => {
                const item = linea.itemCantidad;
                if (!item) return;
                setLineas((previas) => previas.map((previa) => previa.presentacion.presentacionId === id ? {
                  ...previa, ...(linea.historica ? {} : { presentacion: item }), precioReferencia: item.precioFinalReferencia,
                  totalFinal: String(totalLineaPedido(item, linea.cantidadNormalizada, item.precioFinalReferencia) ?? ""),
                  motivoAjuste: "", totalManual: false,
                } : previa));
              }}>Restaurar total original</button>
              <p className="mt-2 font-semibold tabular-nums" aria-live="polite">Total de línea: {total === null ? "Pendiente de valores válidos" : formatCLP(total)}</p>
              {precio !== null && total === null ? <p role="alert" className="text-destructive">Cantidad inválida o importe fuera del rango seguro.</p> : null}
            </fieldset> : null}
          </li>;
        })}
      </ul>
      {enPrecios && lineas.length > 0 ? <p className="text-xs text-muted-foreground">Cada ajuste requiere un motivo. Al cambiar la cantidad, se recalcula la referencia y se conservan los totales ajustados.</p> : null}
      {enPrecios && !validas ? <p role="status" className="text-sm">Completa cliente, ubicación, productos y cantidades válidas para continuar.</p> : null}
      {activo === 1 ? <div role="group" aria-label="Catálogo del pedido" className="flex flex-wrap gap-1 rounded-lg bg-muted/50 p-1">
        <button type="button" className={buttonVariants({ variant: mostrarPromociones ? "ghost" : "secondary", size: "sm" })}
          aria-pressed={!mostrarPromociones} onClick={() => setMostrarPromociones(false)}>Productos</button>
        <button type="button" className={buttonVariants({ variant: mostrarPromociones ? "secondary" : "ghost", size: "sm" })}
          aria-pressed={mostrarPromociones} onClick={() => setMostrarPromociones(true)}>Promociones activas</button>
      </div> : null}
      <div hidden={activo !== 1 || mostrarPromociones}>{activo === 1 ? controlesProductos : null}</div>
      {activo === 1 && mostrarPromociones
        ? <OrderPromotionSelection alAgregar={agregarPromocion} limite={cantidadLineas >= 100} /> : null}
      <div className="rounded-lg border border-border bg-primary/5 px-3 py-2">
        {enPrecios ?
          <p className="font-semibold tabular-nums" aria-live="polite">Subtotal aplicado: {subtotalEdicion !== null ? formatCLP(subtotalEdicion) : "Pendiente de importes válidos dentro del rango seguro"}</p>
          : <p className="font-semibold tabular-nums" aria-live="polite">Subtotal de referencia en CLP: {subtotalReferenciaValido ? formatCLP(subtotal) : "Pendiente de líneas válidas"}</p>}
      </div>
    </section>
    <OrderDeliverySelection
      referenciaUbicacion={referenciaUbicacion}
      fechaInicial={fechaSolicitada}
      fechaOriginalReciclaje={reciclado?.fechaOriginal}
      totalPedidoOriginal={reciclado?.totalPedidoOriginal}
      aceptacion={aceptacion?.entrega}
      modificado={ubicacionModificada || lineasModificadas || promocionesModificadas}
      edicion={edicion}
      despachoEditado={despacho}
      resumenLineas={aceptacion ? resueltas.map((linea) => ({
        id: linea.presentacion.presentacionId,
        presentacion: linea.presentacion,
        cantidad: Number(linea.cantidadNormalizada),
        totalOriginal: linea.totalOriginal ?? 0,
        totalFinal: Number(linea.totalFinal),
        motivoAjuste: linea.motivoAjuste.trim() || null,
        fraccionable: Boolean(linea.itemCantidad && isFractionalKgItem(linea.itemCantidad)),
      })) : undefined}
      precios={borrador}
      promociones={promociones}
      registrarErroresPromociones={(errores) =>
        setErroresPromociones(Object.fromEntries(errores.map(({ id, mensaje }) => [id, mensaje])))}
      historicasEditadas={vistaHistoricas}
      avisoPromociones={!promocionesVigentes && !validandoPromociones ? "Revisa las promociones del paso 2. El borrador conserva la selección guardada." : undefined}
      lineas={lineas}
      catalogo={items}
      clienteNombre={clienteNombre}
      ubicacionResumen={ubicacionResumen}
    />
  </>;
}
