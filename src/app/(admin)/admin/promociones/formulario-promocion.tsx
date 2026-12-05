"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { CatalogImage } from "@/components/media/catalog-image";
import { Button } from "@/components/ui/button";
import { ConfirmationDialog, useConfirmation } from "@/components/ui/confirmation-dialog";
import { ROUTES } from "@/config/routes";
import {
  campoPromocion, dineroPromocion, type DatosPromocion, type DestinoEdicion,
  type Modalidad, type PresentacionCatalogo, type VistaPrevia,
} from "@/lib/admin/promociones-modelo";

import { cotizarPromocion, publicarPromocion } from "./actions";
import { PreciosPromocion } from "./precios-promocion";

type Linea = DatosPromocion["componentes"][number] & { clave: number; etiqueta?: string };
type Entrada = Omit<DatosPromocion, "componentes"> & { componentes: Linea[] };
type ResultadoVista = { clave: string; vista?: VistaPrevia; mensaje?: string };
type Confirmacion = {
  datos: DatosPromocion;
  destino: DestinoEdicion | null;
  solicitud: string;
  firma: string;
};

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";
const vacio: DatosPromocion = {
  nombre: "", descripcion: "", modalidad: "porcentaje", valor: "",
  activar: true, componentes: [],
};

function normalizar(texto: string) {
  return texto.toLocaleLowerCase("es-CL").normalize("NFD").replace(/\p{M}/gu, "");
}

function Foto({ presentacion }: { presentacion: PresentacionCatalogo }) {
  return (
    <div className="relative size-12 shrink-0 overflow-hidden rounded-md bg-muted">
      <CatalogImage
        image={presentacion.ruta_imagen ? { src: presentacion.ruta_imagen, alt: "", fit: "contain" } : undefined}
        fallback="package" sizes="48px" fallbackIconClassName="size-5 sm:size-5"
      />
    </div>
  );
}

function ProductoCatalogo({ opciones, agregar }: {
  opciones: PresentacionCatalogo[];
  agregar: (id: string) => void;
}) {
  const producto = opciones[0];
  const [elegida, setElegida] = useState("");
  const actual = opciones.find((opcion) => opcion.id === elegida) ?? producto;
  return (
    <li className="space-y-2 p-3">
      <div className="flex items-center gap-3">
        <Foto presentacion={producto} />
        <p className="min-w-0 text-sm font-semibold wrap-anywhere">{producto.producto}</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
        <select
          aria-label={`Presentación de ${producto.producto}`}
          value={actual.id}
          onChange={(event) => setElegida(event.target.value)}
          className={campoPromocion}
        >
          {opciones.map((opcion) => (
            <option key={opcion.id} value={opcion.id}>{opcion.nombre} · {dineroPromocion(opcion.precio_final)}</option>
          ))}
        </select>
        <Button type="button" variant="outline" onClick={() => agregar(actual.id)}>Agregar</Button>
      </div>
    </li>
  );
}

export function FormularioPromocion({ catalogo, inicial, destino, administrador }: {
  catalogo: PresentacionCatalogo[];
  inicial?: DatosPromocion & { etiquetas: string[] };
  destino: DestinoEdicion | null;
  administrador: string;
}) {
  const router = useRouter();
  const confirmacion = useConfirmation();
  const [entrada, setEntrada] = useState<Entrada>(() => ({
    ...(inicial ?? vacio),
    componentes: (inicial?.componentes ?? []).map((linea, clave) => ({ ...linea, clave, etiqueta: inicial?.etiquetas[clave] })),
  }));
  const siguienteClave = useRef(entrada.componentes.length);
  const [busqueda, setBusqueda] = useState("");
  const [limite, setLimite] = useState(6);
  const [intento, setIntento] = useState(0);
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
  const cantidadInvalida = datos.componentes.some(({ presentacion_id, cantidad }) => {
    const formato = disponibles.get(presentacion_id)?.fraccionable ? /^\d{1,9}(\.\d{1,3})?$/ : /^\d{1,9}(\.0{1,3})?$/;
    return !formato.test(cantidad) || Number(cantidad) <= 0;
  });
  const validacion = !datos.componentes.length ? "Agrega al menos una presentación del catálogo."
    : datos.componentes.length > 50 ? "Reduce el pack a un máximo de 50 componentes."
    : datos.componentes.some((linea) => !disponibles.has(linea.presentacion_id)) ? "Retira las presentaciones que ya no están disponibles."
    : cantidadInvalida ? "Indica cantidades positivas. Usa hasta tres decimales para kg fraccionables y enteros para las demás presentaciones."
    : !datos.valor ? "Indica el descuento o precio final del pack."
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

  function actualizar(cambio: Partial<Entrada>) {
    setMensaje(null);
    setPrevisualizacion(null);
    setEntrada((actual) => ({ ...actual, ...cambio }));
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

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <fieldset disabled={bloqueado} className="min-w-0 space-y-5">
        <legend className="sr-only">Configuración de la promoción</legend>
        <section className={panel}>
          <h2 className="font-semibold">Datos de la promoción</h2>
          <label className="block space-y-1 text-sm font-medium">
            <span>Nombre</span>
            <input className={campoPromocion} value={entrada.nombre} maxLength={120} required onChange={(event) => actualizar({ nombre: event.target.value })} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>Descripción</span>
            <textarea className={campoPromocion} value={entrada.descripcion} rows={3} maxLength={2000} onChange={(event) => actualizar({ descripcion: event.target.value })} />
          </label>
        </section>

        <section className={panel}>
          <h2 className="font-semibold">Catálogo</h2>
          <label className="block space-y-1 text-sm font-medium">
            <span>Buscar por producto o presentación</span>
            <input type="search" maxLength={120} value={busqueda} className={campoPromocion} onChange={(event) => { setBusqueda(event.target.value); setLimite(6); }} />
          </label>
          {resultados.length ? (
            <>
              <ul className="divide-y divide-border rounded-lg border border-border">
                {resultados.slice(0, limite).map((grupo) => <ProductoCatalogo key={grupo[0].producto_id} opciones={grupo} agregar={agregar} />)}
              </ul>
              {resultados.length > limite ? <Button type="button" variant="outline" onClick={() => setLimite(limite + 6)}>Ver más productos</Button> : null}
            </>
          ) : <p className="text-sm text-muted-foreground">{catalogo.length ? "Sin coincidencias." : "No hay presentaciones disponibles en el catálogo."}</p>}
        </section>

        <section className={panel}>
          <div>
            <h2 className="font-semibold">Composición del pack</h2>
            <p className="text-sm text-muted-foreground">Usa una presentación para una promoción por cantidad o agrega más para armar un combo.</p>
          </div>
          {entrada.componentes.length ? (
            <ol className="divide-y divide-border rounded-lg border border-border">
              {entrada.componentes.map((linea, indice) => {
                const item = disponibles.get(linea.presentacion_id);
                const unidad = item?.fraccionable ? "kg" : item?.cerrada ? "presentaciones" : "unidades";
                return (
                  <li key={linea.clave} className="grid items-end gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
                    <div className="flex min-w-0 items-center gap-2">
                      {item ? <Foto presentacion={item} /> : null}
                      <div className="min-w-0 text-sm wrap-anywhere">
                        <p className="font-medium">{item?.producto ?? linea.etiqueta ?? `Componente ${indice + 1}`}</p>
                        <p className={item ? "text-muted-foreground" : "text-destructive"}>{item?.nombre ?? "Presentación fuera del catálogo disponible"}</p>
                      </div>
                    </div>
                    <label className="grid gap-1 text-xs font-medium">
                      <span>{item ? `Cantidad (${unidad})` : "Cantidad"}</span>
                      <input className={campoPromocion} inputMode={item?.fraccionable ? "decimal" : "numeric"} maxLength={13} value={linea.cantidad}
                        aria-label={`Cantidad del componente ${indice + 1}`} disabled={!item}
                        onChange={(event) => actualizar({ componentes: entrada.componentes.map((e) => e.clave === linea.clave ? { ...e, cantidad: event.target.value } : e) })} />
                    </label>
                    <Button type="button" variant="outline" aria-label={`Retirar componente ${indice + 1}`}
                      onClick={() => actualizar({ componentes: entrada.componentes.filter((e) => e.clave !== linea.clave) })}>Retirar</Button>
                  </li>
                );
              })}
            </ol>
          ) : <p className="text-sm text-muted-foreground">Aún no hay componentes.</p>}
        </section>

        <section className={panel}>
          <h2 className="font-semibold">Precio y publicación</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-medium">
              <span>Modalidad</span>
              <select value={entrada.modalidad} className={campoPromocion} onChange={(event) => actualizar({ modalidad: event.target.value as Modalidad, valor: "" })}>
                <option value="porcentaje">Descuento porcentual</option>
                <option value="precio_final">Precio final del pack</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">
              <span>{entrada.modalidad === "porcentaje" ? "Descuento (%)" : "Precio final (CLP)"}</span>
              <input className={campoPromocion} maxLength={entrada.modalidad === "porcentaje" ? 103 : 19}
                inputMode={entrada.modalidad === "porcentaje" ? "decimal" : "numeric"}
                value={entrada.valor} onChange={(event) => actualizar({ valor: event.target.value })} />
            </label>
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

      <aside className={panel} aria-labelledby="titulo-vista-previa">
        <h2 id="titulo-vista-previa" className="font-semibold">Vista previa del pack</h2>
        {vista ? <PreciosPromocion resumen={vista.cotizacion} componentes={vista.cotizacion.componentes} /> : null}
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
      </aside>

      <ConfirmationDialog confirmation={confirmacion} title="¿Publicar promoción?" confirmLabel="Publicar"
        description={`«${datos.nombre}» se publicará por ${dineroPromocion(vista?.cotizacion.total_promocional_clp ?? null)} por pack y quedará ${activa ? "activa hasta que la desactives" : "inactiva hasta que la actives"}.`} />
    </div>
  );
}
