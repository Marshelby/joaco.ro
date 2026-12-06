"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import { cargarPromocionesPedido, cargarPromocionPedido } from "@/app/(admin)/admin/pedidos/nuevo/actions";
import { CatalogImage } from "@/components/media/catalog-image";
import { buttonVariants } from "@/components/ui/button";
import { IMPORTE_MAXIMO_PEDIDO } from "@/lib/admin/pedido-borrador";
import {
  cantidadComponentePromocion, importesPromocion, subtotalPromociones,
  type GrupoPromocionPedido, type TarjetaPromocionPedido,
} from "@/lib/admin/pedido-promociones";
import { validarPromocionesGuardadas } from "./order-draft-source";
import { dineroPromocion } from "@/lib/admin/promociones-modelo";

export function OrderPromotionSelection({ alAgregar, limite, unidadesSustitucion }: {
  alAgregar: (grupo: GrupoPromocionPedido) => boolean;
  limite: boolean;
  unidadesSustitucion?: number;
}) {
  const [catalogo, setCatalogo] = useState<TarjetaPromocionPedido[] | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [errorCatalogo, setErrorCatalogo] = useState("");
  const [mensaje, setMensaje] = useState<{ error: boolean; texto: string }>();
  const [cargando, setCargando] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const incorporando = useRef(false);
  const activo = useRef(false);
  useLayoutEffect(() => {
    activo.current = true;
    return () => { activo.current = false; };
  }, []);

  useEffect(() => {
    let vigente = true;
    cargarPromocionesPedido().then((items) => {
      if (vigente) setCatalogo(items);
    }).catch(() => {
      if (vigente) setErrorCatalogo("No se pudo consultar el catálogo de promociones.");
    });
    return () => { vigente = false; };
  }, [revision]);

  async function agregar(item: TarjetaPromocionPedido) {
    if (incorporando.current || limite) return;
    incorporando.current = true;
    setCargando(item.promocionVersionId);
    setMensaje(undefined);
    try {
      const ficha = await cargarPromocionPedido(item.promocionId, item.promocionVersionId);
      if (!activo.current) return;
      if (!ficha || ficha.precio !== item.precio || ficha.original !== item.original) {
        setMensaje({ error: true, texto: "La oferta cambió. Actualiza el catálogo y vuelve a elegirla." });
        return;
      }
      const grupo = { ...ficha, id: crypto.randomUUID(), unidades: unidadesSustitucion ?? 1 };
      if (subtotalPromociones([grupo], IMPORTE_MAXIMO_PEDIDO) === null) {
        setMensaje({ error: true, texto: "El importe o la composición supera el límite admitido para esa cantidad de packs." });
        return;
      }
      if (unidadesSustitucion !== undefined) {
        const [error] = await validarPromocionesGuardadas([grupo]);
        if (!activo.current) return;
        if (error) {
          setMensaje({ error: true, texto: error.mensaje });
          return;
        }
      }
      if (!alAgregar(grupo)) {
        setMensaje({ error: true, texto: "Alcanzaste el máximo de 100 líneas y grupos." });
        return;
      }
      setMensaje({ error: false, texto: `${grupo.nombre} se agregó al pedido.` });
    } catch {
      if (activo.current) setMensaje({ error: true, texto: "No fue posible cargar la composición del pack. Reintenta." });
    } finally {
      incorporando.current = false;
      if (activo.current) setCargando(null);
    }
  }

  const termino = busqueda.trim().toLocaleLowerCase("es-CL");
  const resultados = catalogo?.filter((item) => item.nombre.toLocaleLowerCase("es-CL").includes(termino));
  return <div className="space-y-2">
    {unidadesSustitucion !== undefined ? <p className="text-sm">Elige la versión para conservar {unidadesSustitucion} {unidadesSustitucion === 1 ? "pack" : "packs"}.</p> : null}
    <div className="flex flex-wrap items-end justify-between gap-2">
      <label className="min-w-0 flex-1 text-sm font-medium">Buscar promoción
        <input type="search" value={busqueda} onChange={(event) => setBusqueda(event.target.value)}
          className="mt-1 block min-h-10 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm" />
      </label>
      <button type="button" className={buttonVariants({ variant: "outline", size: "sm" })}
        disabled={Boolean(cargando)} onClick={() => {
          setCatalogo(null);
          setErrorCatalogo("");
          setMensaje(undefined);
          setRevision((valor) => valor + 1);
        }}>Actualizar promociones</button>
    </div>
    {errorCatalogo ? <p role="alert" className="text-sm text-destructive">{errorCatalogo}</p>
      : !resultados ? <p role="status" className="text-sm">Cargando promociones activas…</p>
        : !resultados.length ? <p role="status" className="text-sm">{termino ? "No hay coincidencias." : "No hay promociones activas."}</p> : null}
    {resultados?.length ? <div role="region" aria-label="Promociones activas" tabIndex={0}
      className="grid max-h-64 gap-2 overflow-y-auto overscroll-contain rounded-lg border border-border bg-muted/30 p-2 sm:grid-cols-2 lg:grid-cols-3">
      {resultados.map((item) => <button type="button" key={item.promocionVersionId} disabled={limite || Boolean(cargando)}
        aria-label={`${unidadesSustitucion === undefined ? "Agregar" : "Sustituir por"} ${item.nombre} por ${dineroPromocion(item.precio)} por pack`}
        onClick={() => void agregar(item)}
        className="flex min-w-0 items-center gap-2 rounded-lg border border-border bg-card p-2 text-left text-sm hover:border-primary/50 hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60">
        <span className="relative size-11 shrink-0 overflow-hidden rounded-md bg-muted">
          <CatalogImage image={item.rutaImagen ? { src: item.rutaImagen, alt: "", fit: "contain" } : undefined} fallback="package" sizes="44px" fallbackIconClassName="size-5 opacity-50 sm:size-5" />
        </span>
        <span className="min-w-0 flex-1 wrap-anywhere">
          <span className="block font-semibold">{item.nombre}</span>
          <span className="block text-xs tabular-nums text-primary">{dineroPromocion(item.precio)} por pack</span>
          <span className="block text-xs text-muted-foreground">Ahorro {dineroPromocion((BigInt(item.original) - BigInt(item.precio)).toString())}</span>
        </span>
        <Plus className="size-4 shrink-0 text-primary" aria-hidden="true" />
      </button>)}
    </div> : null}
    {limite ? <p role="status" className="text-sm">Alcanzaste el máximo de 100 líneas y grupos.</p> : null}
    {cargando ? <p role="status" className="text-sm">Cargando la composición del pack…</p> : null}
    {mensaje ? <p role={mensaje.error ? "alert" : "status"} className={`text-sm ${mensaje.error ? "text-destructive" : "text-muted-foreground"}`}>{mensaje.texto}</p> : null}
  </div>;
}

export function OrderPromotionGroup({ grupo, error, cambiarUnidades, eliminar, precioHistorico = false }: {
  grupo: GrupoPromocionPedido;
  error?: string;
  precioHistorico?: boolean;
  cambiarUnidades?: (unidades: number) => void;
  eliminar?: () => void;
}) {
  const { subtotal, ahorro } = importesPromocion(grupo);
  const boton = buttonVariants({ variant: "outline", size: "icon-sm" });
  return <div className="min-w-0 rounded-lg border border-primary/20 bg-primary/5 p-2.5 text-sm">
    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 wrap-anywhere">
        <p className="font-semibold">{grupo.nombre}</p>
        <p className="text-xs text-muted-foreground">{grupo.unidades} {grupo.unidades === 1 ? "pack" : "packs"} · {dineroPromocion(grupo.precio)} por pack{precioHistorico ? " · Precio de la versión guardada" : ""}</p>
      </div>
      <div className="text-right tabular-nums">
        <p className="font-semibold text-primary">{dineroPromocion(subtotal.toString())}</p>
        <p className="text-xs text-muted-foreground">Ahorro {dineroPromocion(ahorro.toString())}</p>
      </div>
    </div>
    <details className="group mt-2">
      <summary className="flex w-fit cursor-pointer items-center gap-1 text-xs font-medium text-primary">
        <ChevronDown aria-hidden="true" className="size-4 -rotate-90 group-open:rotate-0" />
        Ver componentes
      </summary>
      <ul className="mt-1 divide-y divide-border text-xs">
        {grupo.componentes.map((item) => <li key={item.posicion} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 py-1.5">
          <span className="min-w-0 wrap-anywhere">{item.nombre} · {item.presentacion}</span>
          <span className="tabular-nums text-muted-foreground">
            {cantidadComponentePromocion(item.cantidad, grupo.unidades)} {item.modo === "kg_fraccionable"
              ? "kg" : `× ${cantidadComponentePromocion(item.cantidadPresentacion, 1)} ${item.unidad}`}
          </span>
        </li>)}
      </ul>
    </details>
    {cambiarUnidades || eliminar ? <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border pt-2">
      {cambiarUnidades ? <>
        <button type="button" className={boton} aria-label={`Disminuir packs de ${grupo.nombre}`} disabled={grupo.unidades <= 1}
          onClick={() => cambiarUnidades(grupo.unidades - 1)}>−</button>
        <span className="min-w-8 px-1 text-center font-medium tabular-nums" aria-live="polite">{grupo.unidades}</span>
        <button type="button" className={boton} aria-label={`Aumentar packs de ${grupo.nombre}`}
          disabled={subtotalPromociones([{ ...grupo, unidades: grupo.unidades + 1 }], IMPORTE_MAXIMO_PEDIDO) === null}
          onClick={() => cambiarUnidades(grupo.unidades + 1)}>+</button>
      </> : null}
      {eliminar ? <button type="button" aria-label={`Quitar promoción ${grupo.nombre}`}
        className={buttonVariants({ variant: "ghost", size: "icon-sm", className: "ml-auto text-muted-foreground hover:text-destructive" })}
        onClick={eliminar}><Trash2 aria-hidden="true" /></button> : null}
    </div> : null}
    {error ? <p role="alert" className="mt-2 text-xs text-destructive">{error}</p> : null}
  </div>;
}
