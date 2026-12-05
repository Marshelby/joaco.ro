"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { Check, Minus, Plus, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog, useConfirmation } from "@/components/ui/confirmation-dialog";
import { ROUTES } from "@/config/routes";
import {
  campoPromocion, dineroPromocion, type DatosPromocion, type DestinoEdicion,
  type Modalidad, type PresentacionCatalogo, type VistaPrevia,
} from "@/lib/admin/promociones-modelo";
import { cn } from "@/lib/utils";

import { cotizarPromocion, publicarPromocion } from "./actions";
import { FotoProducto } from "./foto-producto";
import { AsignacionesPromocion, PrecioPromocion } from "./precios-promocion";

type ReferenciaProducto = { nombre: string; presentacion: string; ruta?: string | null };
type Linea = DatosPromocion["componentes"][number] & { clave: number; referencia?: ReferenciaProducto };
type Entrada = Omit<DatosPromocion, "componentes"> & { componentes: Linea[] };
type ResultadoVista = { clave: string; vista?: VistaPrevia; mensaje?: string };
type Confirmacion = {
  datos: DatosPromocion;
  destino: DestinoEdicion | null;
  solicitud: string;
  firma: string;
};

const panel = "min-w-0 space-y-3 rounded-xl border border-border bg-card p-3 sm:p-4";
const escritorioAlto = "@min-[54rem]:[@media(min-height:48rem)]:sticky @min-[54rem]:[@media(min-height:48rem)]:top-4 @min-[54rem]:[@media(min-height:48rem)]:max-h-[calc(100dvh-2rem)]";
const salto = "inline-flex min-h-11 items-center rounded text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-ring @min-[54rem]:hidden";
const vacio: DatosPromocion = {
  nombre: "", descripcion: "", modalidad: "porcentaje", valor: "",
  activar: true, componentes: [],
};
const enteroCLP = /^\d{1,19}$/;

function leerImporteCLP(texto: string) {
  const importe = texto.trim();
  if (/^\$?\s*(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(importe)) {
    return importe.replace(/[^\d]/g, "");
  }
  return importe;
}

function normalizar(texto: string) {
  return texto.toLocaleLowerCase("es-CL").normalize("NFD").replace(/\p{M}/gu, "");
}

function ProductoCatalogo({ opciones, agregar, seleccionadas, bloqueado, termino }: {
  opciones: PresentacionCatalogo[];
  agregar: (id: string) => void;
  seleccionadas: Set<string>;
  bloqueado: boolean;
  termino: string;
}) {
  const producto = opciones[0];
  const [elegida, setElegida] = useState("");
  const actual = opciones.find((opcion) => opcion.id === elegida)
    ?? opciones.find((opcion) => normalizar(`${opcion.producto} ${opcion.nombre}`).includes(termino))
    ?? producto;
  const enPack = seleccionadas.has(actual.id);

  return (
    <li className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-card">
      <FotoProducto ruta={producto.ruta_imagen} portada />
      <div className="flex flex-1 flex-col gap-2 p-2.5">
        <h3 className="text-sm leading-snug font-semibold wrap-anywhere">{producto.producto}</h3>
        <div className="mt-auto space-y-2">
          {opciones.length > 1 ? (
            <select aria-label={`Presentación de ${producto.producto}`} value={actual.id}
              onChange={(event) => setElegida(event.target.value)} className={campoPromocion}>
              {opciones.map((opcion) => (
                <option key={opcion.id} value={opcion.id}>{opcion.nombre} · {dineroPromocion(opcion.precio_final)}</option>
              ))}
            </select>
          ) : null}
          <p className="text-xs text-muted-foreground wrap-anywhere">{actual.nombre}</p>
          <p className="text-sm font-semibold tabular-nums wrap-anywhere">
            {dineroPromocion(actual.precio_final)} <span className="text-xs font-normal text-muted-foreground">/ {actual.fraccionable ? "kg" : "presentación"}</span>
          </p>
          <Button type="button" variant="outline" className="w-full gap-1 px-1 aria-disabled:bg-primary/5 aria-disabled:text-muted-foreground" disabled={bloqueado || enPack} focusableWhenDisabled={!bloqueado}
            aria-label={`${enPack ? "En el pack" : "Agregar"}: ${producto.producto}, ${actual.nombre}`} onClick={() => agregar(actual.id)}>
            {enPack ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {enPack ? "En el pack" : "Agregar"}
          </Button>
        </div>
      </div>
    </li>
  );
}

function formatoCantidad(fraccionable?: boolean) {
  return fraccionable ? /^\d{1,9}(\.\d{1,3})?$/ : /^\d{1,9}(\.0{1,3})?$/;
}

export function FormularioPromocion({ catalogo, inicial, destino, administrador }: {
  catalogo: PresentacionCatalogo[];
  inicial?: DatosPromocion & { referencias: ReferenciaProducto[] };
  destino: DestinoEdicion | null;
  administrador: string;
}) {
  const router = useRouter();
  const confirmacion = useConfirmation();
  const [entrada, setEntrada] = useState<Entrada>(() => ({
    ...(inicial ?? vacio),
    componentes: (inicial?.componentes ?? []).map((linea, clave) => ({ ...linea, clave, referencia: inicial?.referencias[clave] })),
  }));
  const siguienteClave = useRef(entrada.componentes.length);
  const [busqueda, setBusqueda] = useState("");
  const listaCatalogo = useRef<HTMLDivElement>(null);
  const [intento, setIntento] = useState(0);
  const [editandoImporte, setEditandoImporte] = useState(false);
  const [porcentajeAnterior, setPorcentajeAnterior] = useState("");
  const [previsualizacion, setPrevisualizacion] = useState<ResultadoVista | null>(null);
  const [mensaje, setMensaje] = useState<{ texto: string; error?: boolean } | null>(null);
  const [comprobacion, setComprobacion] = useState<Confirmacion | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [publicada, setPublicada] = useState(false);
  const enviando = useRef(false);
  const claveRecuperacion = `hidro-leufu:publicar-promocion:${administrador}:${destino?.id ?? "nueva"}`;

  useEffect(() => {
    // Recuperar el mismo envío tras una recarga de esta pestaña.
    const temporizador = window.setTimeout(() => {
      try {
        const guardada = sessionStorage.getItem(claveRecuperacion);
        if (!guardada) return;
        const pendiente = JSON.parse(guardada) as Confirmacion;
        setEntrada({
          ...pendiente.datos,
          componentes: pendiente.datos.componentes.map((linea, clave) => ({ ...linea, clave })),
        });
        siguienteClave.current = pendiente.datos.componentes.length;
        setComprobacion(pendiente);
      } catch {
        // El reintento dentro de la misma pantalla también funciona sin almacenamiento.
      }
    }, 0);
    return () => window.clearTimeout(temporizador);
  }, [claveRecuperacion]);

  const disponibles = useMemo(() => new Map(catalogo.map((item) => [item.id, item])), [catalogo]);
  const productos = useMemo(() => {
    const grupos = new Map<string, PresentacionCatalogo[]>();
    for (const item of catalogo) {
      const grupo = grupos.get(item.producto_id) ?? [];
      grupo.push(item);
      grupos.set(item.producto_id, grupo);
    }
    return [...grupos.values()].sort((a, b) => a[0].producto.localeCompare(b[0].producto, "es-CL"));
  }, [catalogo]);
  const termino = normalizar(busqueda.trim());
  const resultados = productos.filter((grupo) => grupo.some((item) => normalizar(`${item.producto} ${item.nombre}`).includes(termino)));

  const datos = useMemo<DatosPromocion>(() => ({
    nombre: entrada.nombre.trim(),
    descripcion: entrada.descripcion.trim(),
    modalidad: entrada.modalidad,
    valor: entrada.valor.trim().replace(",", "."),
    activar: entrada.activar,
    componentes: entrada.componentes.map(({ presentacion_id, cantidad }) => ({ presentacion_id, cantidad: cantidad.trim().replace(",", ".") })),
  }), [entrada]);
  const clave = JSON.stringify(datos);
  const precioFijo = datos.modalidad === "precio_final";
  const importeInvalido = precioFijo && (!enteroCLP.test(datos.valor) || !/[1-9]/.test(datos.valor));
  const cantidadInvalida = datos.componentes.some(({ presentacion_id, cantidad }) => {
    const formato = formatoCantidad(disponibles.get(presentacion_id)?.fraccionable);
    return !formato.test(cantidad) || Number(cantidad) <= 0;
  });
  const validacion = !datos.componentes.length ? "Agrega al menos una presentación del catálogo."
    : datos.componentes.length > 50 ? "Reduce el pack a un máximo de 50 componentes."
    : datos.componentes.some((linea) => !disponibles.has(linea.presentacion_id)) ? "Retira las presentaciones que ya no están disponibles."
    : cantidadInvalida ? "Indica cantidades positivas. Usa hasta tres decimales para kg fraccionables y enteros para las demás presentaciones."
    : importeInvalido ? "Indica un precio final positivo en pesos enteros."
    : !datos.valor ? "Indica el descuento del pack."
    : !datos.nombre ? "Indica el nombre de la promoción."
    : null;

  useEffect(() => {
    if (validacion || comprobacion || publicada) return;
    let vigente = true;
    const temporizador = window.setTimeout(async () => {
      try {
        const resultado = await cotizarPromocion(datos, destino);
        if (!vigente) return;
        setPrevisualizacion(resultado.tipo === "cotizacion"
          ? { clave, vista: resultado.vista }
          : { clave, mensaje: resultado.mensaje });
      } catch {
        if (vigente) setPrevisualizacion({ clave, mensaje: "No se pudo obtener la cotización. Intenta nuevamente." });
      }
    }, 400);
    return () => {
      vigente = false;
      window.clearTimeout(temporizador);
    };
  }, [datos, destino, clave, validacion, intento, comprobacion, publicada]);

  const respuesta = validacion || previsualizacion?.clave !== clave ? null : previsualizacion;
  const vista = respuesta?.vista;
  const bloqueado = guardando || publicada || comprobacion !== null;
  const activa = destino?.activa ?? entrada.activar;
  const importe = precioFijo ? entrada.valor : vista?.cotizacion.total_promocional_clp ?? "";
  const importeVisible = !editandoImporte && enteroCLP.test(importe) ? dineroPromocion(importe) : importe;

  function actualizar(cambio: Partial<Entrada>) {
    setMensaje(null);
    setPrevisualizacion(null);
    setEntrada((actual) => ({ ...actual, ...cambio }));
  }

  function cambiarModalidad(modalidad: Modalidad) {
    if (modalidad === entrada.modalidad) return;
    if (modalidad === "precio_final") {
      setPorcentajeAnterior(entrada.valor);
      actualizar({ modalidad, valor: vista?.cotizacion.total_promocional_clp ?? "" });
    } else {
      actualizar({ modalidad, valor: porcentajeAnterior });
    }
  }

  function ajustarImporte(texto: string) {
    const valor = leerImporteCLP(texto);
    if (valor === importe) return;
    if (!precioFijo) setPorcentajeAnterior(entrada.valor);
    actualizar({ modalidad: "precio_final", valor });
  }

  function agregar(id: string) {
    if (entrada.componentes.length >= 50) {
      setMensaje({ texto: "El pack admite hasta 50 componentes.", error: true });
      return;
    }
    // Una presentación se agrega una vez desde el selector. Su cantidad se ajusta en composición.
    if (entrada.componentes.some((linea) => linea.presentacion_id === id)) {
      setMensaje({ texto: "Esta presentación ya está en la composición. Puedes cambiar su cantidad allí." });
      return;
    }
    const linea = { clave: siguienteClave.current++, presentacion_id: id, cantidad: "1" };
    actualizar({ componentes: [...entrada.componentes, linea] });
  }

  async function publicar(pendiente: Confirmacion) {
    if (enviando.current) return;
    enviando.current = true;
    setGuardando(true);
    setMensaje(null);
    try {
      sessionStorage.setItem(claveRecuperacion, JSON.stringify(pendiente));
    } catch {
      // La idempotencia del reintento en memoria sigue disponible.
    }
    try {
      const resultado = await publicarPromocion(pendiente.datos, pendiente.destino, pendiente.solicitud, pendiente.firma);
      if (resultado.tipo === "incierto") {
        setComprobacion(pendiente);
        return;
      }
      try {
        sessionStorage.removeItem(claveRecuperacion);
      } catch {
        // El estado de esta pantalla recibe igualmente el resultado definitivo.
      }
      setComprobacion(null);
      if (resultado.tipo === "cotizacion") {
        setPrevisualizacion({ clave, vista: resultado.vista });
        setMensaje({ texto: "El catálogo cambió. Revisa la cotización actualizada y confirma nuevamente." });
      } else if (resultado.tipo === "error") {
        setPrevisualizacion(null);
        setMensaje({ texto: resultado.mensaje, error: true });
      } else {
        setPublicada(true);
        router.replace(`${ROUTES.adminPromotionDetail(resultado.id)}?version=${resultado.versionId}&publicada=1`);
      }
    } catch {
      setComprobacion(pendiente);
    } finally {
      enviando.current = false;
      setGuardando(false);
    }
  }

  const seleccionadas = new Set(entrada.componentes.map((linea) => linea.presentacion_id));

  function cambiarCantidad(claveLinea: number, cantidad: string) {
    actualizar({ componentes: entrada.componentes.map((linea) => linea.clave === claveLinea ? { ...linea, cantidad } : linea) });
  }

  return (
    <div className="@container">
      <div className="grid items-start gap-4 @min-[54rem]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <fieldset disabled={bloqueado} className="min-w-0 space-y-4">
          <legend className="sr-only">Configuración de la promoción</legend>
          <section className={panel}>
            <h2 className="font-semibold">Datos de la promoción</h2>
            <label className="block space-y-1 text-sm font-medium">
              <span>Nombre</span>
              <input className={campoPromocion} value={entrada.nombre} maxLength={120} required onChange={(event) => actualizar({ nombre: event.target.value })} />
            </label>
            <label className="block space-y-1 text-sm font-medium">
              <span>Descripción</span>
              <textarea className={campoPromocion} value={entrada.descripcion} rows={2} maxLength={2000} onChange={(event) => actualizar({ descripcion: event.target.value })} />
            </label>
          </section>

          <section className={panel} aria-labelledby="titulo-catalogo">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <h2 id="titulo-catalogo" tabIndex={-1} className="font-semibold">Catálogo</h2>
              <a href="#titulo-pack" className={salto}>Ir al pack ({entrada.componentes.length})</a>
            </div>
            <div className="space-y-1">
              <label htmlFor="buscar-catalogo-promocion" className="block text-sm font-medium">Buscar por producto o presentación</label>
              <div className="relative">
                <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <input id="buscar-catalogo-promocion" type="search" maxLength={120} value={busqueda} className={`${campoPromocion} pl-9`} onChange={(event) => {
                  setBusqueda(event.target.value);
                  if (listaCatalogo.current) listaCatalogo.current.scrollTop = 0;
                }} />
              </div>
            </div>
            <p aria-live="polite" className="text-xs text-muted-foreground">
              {resultados.length ? `${resultados.length} ${resultados.length === 1 ? "producto" : "productos"}` : catalogo.length ? "Sin coincidencias." : "No hay presentaciones disponibles en el catálogo."}
            </p>
            {resultados.length ? (
              <div ref={listaCatalogo} role="region" aria-label="Resultados del catálogo" tabIndex={0}
                className="max-h-[min(26rem,55dvh)] overflow-y-auto rounded-lg p-1 focus-visible:outline-2 focus-visible:outline-ring @min-[54rem]:max-h-[min(38rem,65dvh)]">
                <ul className="grid gap-2 @min-[17rem]:grid-cols-2 @min-[66rem]:grid-cols-3">
                  {resultados.map((grupo) => (
                    <ProductoCatalogo key={grupo[0].producto_id} opciones={grupo} agregar={agregar} seleccionadas={seleccionadas} bloqueado={bloqueado} termino={termino} />
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </fieldset>

        <aside aria-labelledby="titulo-pack" className={`flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-3 sm:p-4 ${escritorioAlto}`}>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <h2 id="titulo-pack" tabIndex={-1} className="font-semibold">Composición del pack</h2>
            <a href="#titulo-catalogo" className={salto}>Volver al catálogo</a>
          </div>
          <div className="min-h-0 space-y-3 p-1 @min-[54rem]:[@media(min-height:48rem)]:overflow-y-auto">
            <fieldset disabled={bloqueado} className="min-w-0 space-y-3">
              <legend className="sr-only">Componentes y precio</legend>
              {entrada.componentes.length ? (
                <div role="region" aria-label="Componentes seleccionados" tabIndex={0}
                  className="max-h-[min(17rem,38dvh)] overflow-y-auto rounded-lg border border-border p-1 focus-visible:outline-2 focus-visible:outline-ring">
                  <ol className="divide-y divide-border">
                    {entrada.componentes.map((linea, indice) => {
                      const item = disponibles.get(linea.presentacion_id);
                      const nombre = item?.producto ?? linea.referencia?.nombre ?? `Componente ${indice + 1}`;
                      const unidad = item?.fraccionable ? "kg" : item?.cerrada ? "presentaciones" : "unidades";
                      const presentacion = item?.nombre ?? linea.referencia?.presentacion;
                      const etiqueta = presentacion ? `${nombre}, ${presentacion}` : nombre;
                      const cotizada = vista?.cotizacion.componentes[indice];
                      const cantidad = linea.cantidad.trim().replace(",", ".");
                      const escala = item?.fraccionable ? 1000 : 1;
                      const valor = formatoCantidad(item?.fraccionable).test(cantidad) ? Math.round(Number(cantidad) * escala) : 0;
                      const maximo = 1_000_000_000 * escala - 1;

                      return (
                        <li key={linea.clave} className="space-y-1.5 px-1.5 py-2 text-sm">
                          <div className="flex min-w-0 items-start gap-2">
                            <FotoProducto ruta={item?.ruta_imagen ?? linea.referencia?.ruta} />
                            <div className="min-w-0 flex-1 wrap-anywhere">
                              <p className="font-semibold">{nombre}</p>
                              {presentacion ? <p className="text-xs text-muted-foreground">{presentacion}</p> : null}
                              {item ? (
                                <p className="text-xs text-muted-foreground tabular-nums">
                                  {dineroPromocion(cotizada?.precio_final_unitario_original_clp ?? item.precio_final)} / {item.fraccionable ? "kg" : "presentación"}
                                </p>
                              ) : <p className="text-xs text-destructive">Presentación fuera del catálogo disponible</p>}
                            </div>
                            <Button type="button" size="icon" variant="ghost" className="size-11 text-destructive" aria-label={`Retirar ${etiqueta}`}
                              disabled={bloqueado} onClick={() => actualizar({ componentes: entrada.componentes.filter((e) => e.clave !== linea.clave) })}>
                              <Trash2 aria-hidden="true" />
                            </Button>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
                            <div role="group" aria-label={`Cantidad de ${etiqueta}`} className="flex max-w-full items-center rounded-lg border border-border">
                              <Button type="button" size="icon" variant="ghost" className="size-11 aria-disabled:opacity-45" aria-label={`Disminuir cantidad de ${etiqueta}`}
                                disabled={bloqueado || !item || valor <= 1} focusableWhenDisabled={!bloqueado && Boolean(item)} onClick={() => cambiarCantidad(linea.clave, String((valor - 1) / escala))}>
                                <Minus aria-hidden="true" />
                              </Button>
                              <input className="h-11 w-24 min-w-0 rounded bg-background px-1 text-center text-sm tabular-nums focus-visible:outline-2 focus-visible:outline-ring"
                                inputMode={item?.fraccionable ? "decimal" : "numeric"} maxLength={13} value={linea.cantidad}
                                aria-label={`Cantidad de ${etiqueta}${item ? ` en ${unidad}` : ""}`} disabled={!item}
                                onChange={(event) => cambiarCantidad(linea.clave, event.target.value)} />
                              <Button type="button" size="icon" variant="ghost" className="size-11 aria-disabled:opacity-45" aria-label={`Aumentar cantidad de ${etiqueta}`}
                                disabled={bloqueado || !item || valor < 1 || valor >= maximo} focusableWhenDisabled={!bloqueado && Boolean(item)} onClick={() => cambiarCantidad(linea.clave, String((valor + 1) / escala))}>
                                <Plus aria-hidden="true" />
                              </Button>
                            </div>
                            <div className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
                              {item ? <p>{unidad}</p> : null}
                              {cotizada ? <p>Subtotal <strong className="text-foreground tabular-nums">{dineroPromocion(cotizada.total_original_clp)}</strong></p> : null}
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">Agrega una presentación del catálogo para armar el pack.</p>}
              <section className="space-y-2 border-t border-border pt-3">
                <h2 className="font-semibold">Precio y activación</h2>
                <div className="grid gap-2 min-[420px]:grid-cols-2">
                  <label className="grid gap-1 text-sm font-medium">
                    <span>Modalidad</span>
                    <select value={entrada.modalidad} className={campoPromocion} onChange={(event) => cambiarModalidad(event.target.value as Modalidad)}>
                      <option value="porcentaje">Descuento porcentual</option>
                      <option value="precio_final">Precio final del pack</option>
                    </select>
                  </label>
                  {!precioFijo ? (
                    <label className="grid gap-1 text-sm font-medium">
                      <span>Descuento (%)</span>
                      <input className={campoPromocion} maxLength={103} inputMode="decimal"
                        value={entrada.valor} onChange={(event) => actualizar({ valor: event.target.value })} />
                    </label>
                  ) : null}
                </div>
                {destino ? (
                  <p className="text-sm text-muted-foreground">{activa ? "La nueva versión reemplazará a la versión activa." : "La promoción seguirá inactiva después de publicar la nueva versión."}</p>
                ) : (
                  <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                    <input type="checkbox" checked={entrada.activar} onChange={(event) => actualizar({ activar: event.target.checked })} />
                    Activar al publicar
                  </label>
                )}
              </section>
            </fieldset>

            {vista ? <AsignacionesPromocion componentes={vista.cotizacion.componentes} /> : null}
            <div aria-live="polite" className="space-y-2 text-sm">
              {validacion ? <p className="text-muted-foreground">{validacion}</p> : null}
              {!validacion && !respuesta && !mensaje ? <p role="status" className="text-muted-foreground">Cotizando con el catálogo vigente…</p> : null}
              {respuesta?.mensaje ? <p role="alert" className="text-destructive">{respuesta.mensaje}</p> : null}
              {mensaje ? <p role={mensaje.error ? "alert" : "status"} className={mensaje.error ? "text-destructive" : "text-muted-foreground"}>{mensaje.texto}</p> : null}
              {comprobacion ? <p role="alert">No se pudo confirmar el resultado. Reintenta la misma solicitud para comprobar si se publicó.</p> : null}
            </div>
            {!validacion && (respuesta?.mensaje || mensaje?.error) && !bloqueado ? (
              <Button type="button" variant="outline" onClick={() => { setMensaje(null); setPrevisualizacion(null); setIntento((previo) => previo + 1); }}>Volver a cotizar</Button>
            ) : null}
          </div>
          <div className="shrink-0 space-y-2 border-t border-border pt-3">
            <PrecioPromocion resumen={vista?.cotizacion ?? null} editor={
              <div className="mt-1 space-y-1">
                <input aria-label="Precio promocional por pack en pesos chilenos"
                  aria-describedby="ayuda-precio-promocional"
                  aria-invalid={importeInvalido || undefined}
                  className={cn(campoPromocion, "border-primary/35 text-2xl font-bold tracking-tight sm:text-3xl")}
                  inputMode="numeric" maxLength={32} value={importeVisible} placeholder="—"
                  disabled={bloqueado} readOnly={!precioFijo && !vista}
                  onFocus={() => setEditandoImporte(true)} onBlur={() => setEditandoImporte(false)}
                  onChange={(event) => ajustarImporte(event.target.value)} />
                <p id="ayuda-precio-promocional" className="text-xs font-normal tracking-normal text-muted-foreground">
                  {precioFijo ? "Ajusta aquí el precio fijo en CLP." : "Ajusta el importe cotizado para fijar el precio en CLP."}
                </p>
                {precioFijo ? (
                  <button type="button" disabled={bloqueado} onClick={() => cambiarModalidad("porcentaje")}
                    className="block min-h-8 rounded text-xs font-medium tracking-normal underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50">
                    Volver al cálculo porcentual
                  </button>
                ) : null}
              </div>
            } />
            {comprobacion ? (
              <Button type="button" className="w-full" disabled={guardando} onClick={() => void publicar(comprobacion)}>Comprobar publicación</Button>
            ) : (
              <Button type="button" className="w-full" disabled={!vista || bloqueado} onClick={(event) => {
                if (!vista) return;
                const pendiente = { datos, destino, solicitud: vista.solicitud, firma: vista.firma };
                confirmacion.ask(() => void publicar(pendiente), event.currentTarget);
              }}>
                {guardando ? "Publicando…" : publicada ? "Publicada" : destino ? "Publicar nueva versión" : "Publicar promoción"}
              </Button>
            )}
          </div>
        </aside>
      </div>

      <ConfirmationDialog confirmation={confirmacion} title="¿Publicar promoción?" confirmLabel="Publicar"
        description={`«${datos.nombre}» se publicará por ${dineroPromocion(vista?.cotizacion.total_promocional_clp ?? null)} por pack y quedará ${activa ? "activa hasta que la desactives" : "inactiva hasta que la actives"}.`} />
    </div>
  );
}
