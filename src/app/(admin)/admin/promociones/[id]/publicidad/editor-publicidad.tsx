"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Download } from "lucide-react";
import { z } from "zod";

import { actionLinkVariants } from "@/components/ui/action-link";
import { Button } from "@/components/ui/button";
import { avisosPublicidad, dimensionesPublicidad, plantillasPublicidad, type IdPlantilla } from "@/lib/admin/publicidad-promociones/opciones";

type EstadoPromocion = keyof typeof avisosPublicidad | "vigente";
type Resultado = { clave: string } & ({ url: string; faltantes: string[] } | { error: string });

const api = "/api/admin/promociones/publicidad";
const mensajeApi = z.object({ mensaje: z.string() });
const fotosPendientes = z.array(z.string()).min(1);

async function validarRespuesta(respuesta: Response) {
  if (respuesta.redirected || respuesta.status === 401 || respuesta.status === 403) {
    throw new Error("Vuelve a iniciar sesión con permisos de administración.");
  }
  const tipo = respuesta.headers.get("content-type");
  if (!respuesta.ok) {
    const datos: unknown = tipo?.includes("application/json") ? await respuesta.json() : null;
    const mensaje = mensajeApi.safeParse(datos);
    throw new Error(mensaje.success ? mensaje.data.mensaje : "No se pudo cargar la imagen.");
  }
  return tipo;
}

async function leerPieza(respuesta: Response) {
  const tipo = await validarRespuesta(respuesta);
  if (tipo === "image/png") return { imagen: await respuesta.blob(), faltantes: [] };
  if (!tipo?.startsWith("multipart/form-data;")) throw new Error("El formato de la vista previa es inválido.");

  const partes = await respuesta.formData();
  const imagen = partes.get("vista");
  const lista = partes.get("faltantes");
  if (!(imagen instanceof Blob) || imagen.type !== "image/png" || typeof lista !== "string") {
    throw new Error("La vista previa provisional está incompleta.");
  }
  const faltantes = fotosPendientes.safeParse(JSON.parse(lista));
  if (!faltantes.success) throw new Error("La vista previa provisional está incompleta.");
  return { imagen, faltantes: faltantes.data };
}

function TarjetaPlantilla({ id, nombre, elegida, seleccionar }: {
  id: IdPlantilla;
  nombre: string;
  elegida: boolean;
  seleccionar: () => void;
}) {
  const [intento, setIntento] = useState(0);
  const [resultado, setResultado] = useState<({ intento: number } & ({ url: string } | { error: string })) | null>(null);
  const actual = resultado?.intento === intento ? resultado : null;

  useEffect(() => {
    const control = new AbortController();
    let url: string | undefined;
    async function cargar() {
      try {
        const respuesta = await fetch(`${api}?plantilla=${encodeURIComponent(id)}`, {
          signal: control.signal, cache: "no-store",
        });
        if (await validarRespuesta(respuesta) !== "image/webp") throw new Error("Miniatura no disponible.");
        const imagen = await respuesta.blob();
        if (control.signal.aborted) return;
        url = URL.createObjectURL(imagen);
        setResultado({ intento, url });
      } catch (fallo) {
        if (control.signal.aborted) return;
        setResultado({ intento, error: fallo instanceof Error ? fallo.message : "Miniatura no disponible." });
      }
    }
    void cargar();
    return () => {
      control.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, intento]);

  return (
    <div className="min-w-0 space-y-2">
      <label className="block cursor-pointer">
        <input type="radio" name="plantilla-publicidad" className="peer sr-only" checked={elegida} onChange={seleccionar} />
        <span className="block overflow-hidden rounded-lg border border-border bg-muted peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4">
          {actual && "url" in actual ? (
            <Image unoptimized src={actual.url} alt="" width={216} height={288} className="aspect-[3/4] w-full object-contain" />
          ) : (
            <span role="status" className="grid aspect-[3/4] place-items-center px-2 text-center text-xs text-muted-foreground">
              {actual ? "Miniatura no disponible" : "Cargando miniatura…"}
            </span>
          )}
          <span className="block bg-card px-2 py-2 text-center text-sm font-semibold">{nombre}</span>
        </span>
      </label>
      {actual && "error" in actual && (
        <>
          <p role="status" className="text-xs text-destructive">{actual.error}</p>
          <Button aria-label={`Reintentar miniatura de ${nombre}`}
            type="button" size="sm" variant="outline" className="w-full" onClick={() => setIntento((i) => i + 1)}>
            Reintentar
          </Button>
        </>
      )}
    </div>
  );
}

export function EditorPublicidad({ id, version, numero, nombre, estadoInicial }: {
  id: string;
  version: string;
  numero: number;
  nombre: string;
  estadoInicial: EstadoPromocion;
}) {
  const [plantilla, setPlantilla] = useState<IdPlantilla>(plantillasPublicidad[0].id);
  const [pagina, setPagina] = useState(1);
  const [paginas, setPaginas] = useState(1);
  const [estado, setEstado] = useState(estadoInicial);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [intento, setIntento] = useState(0);
  const intentoActivo = useRef(0);
  const cuerpo = JSON.stringify({ id, version, plantilla, pagina });
  const clave = `${intento}:${cuerpo}`;
  const actual = resultado?.clave === clave ? resultado : null;
  const vista = actual && "url" in actual ? actual : null;
  const error = actual && "error" in actual ? actual.error : null;
  const provisional = Boolean(vista?.faltantes.length);

  function reintentar() {
    intentoActivo.current += 1;
    setIntento(intentoActivo.current);
  }

  function irAPagina(destino: number) {
    setPagina(destino);
    reintentar();
  }

  useEffect(() => {
    const control = new AbortController();
    let recurso: string | undefined;
    async function generar() {
      try {
        const respuesta = await fetch(api, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: cuerpo,
          signal: control.signal,
          cache: "no-store",
        });
        const { imagen, faltantes } = await leerPieza(respuesta);
        if (control.signal.aborted || intentoActivo.current !== intento) return;
        const total = Number(respuesta.headers.get("x-paginas-publicidad"));
        if (Number.isInteger(total) && total > 0) setPaginas(total);
        const estadoRespuesta = respuesta.headers.get("x-estado-promocion");
        if (estadoRespuesta === "vigente" || estadoRespuesta === "inactiva" || estadoRespuesta === "historica") setEstado(estadoRespuesta);
        recurso = URL.createObjectURL(imagen);
        setResultado({ clave, url: recurso, faltantes });
      } catch (fallo) {
        if (control.signal.aborted || intentoActivo.current !== intento) return;
        setResultado({ clave, error: fallo instanceof Error ? fallo.message : "No se pudo generar la vista previa." });
      }
    }
    void generar();
    return () => {
      control.abort();
      if (recurso) URL.revokeObjectURL(recurso);
    };
  }, [clave, cuerpo, intento]);

  return (
    <div className="space-y-6">
      <fieldset className="min-w-0 rounded-xl border border-border bg-card px-4 pb-4 sm:px-5">
        <legend className="px-2 font-semibold">Selecciona tu plantilla</legend>
        <div className="grid max-w-64 grid-cols-2 gap-3 p-2 sm:max-w-[34rem] sm:grid-cols-4">
          {plantillasPublicidad.map((opcion) => (
            <TarjetaPlantilla key={opcion.id} {...opcion} elegida={plantilla === opcion.id}
              seleccionar={() => { setPlantilla(opcion.id); setPaginas(1); irAPagina(1); }} />
          ))}
        </div>
      </fieldset>

      <section className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="vista-publicidad">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="vista-publicidad" className="text-lg font-semibold">Vista previa de tu promoción</h2>
            <p className="text-sm text-muted-foreground">PNG · {dimensionesPublicidad.ancho} × {dimensionesPublicidad.alto} px</p>
          </div>
          {vista && !provisional ? (
            <a className={actionLinkVariants({ className: "gap-2" })} href={vista.url}
              download={`hidro-leufu-${id}-v${numero}-${plantilla}-p${pagina}.png`}>
              <Download aria-hidden="true" className="size-4" /> Descargar PNG
            </a>
          ) : <Button disabled><Download aria-hidden="true" /> Descargar PNG</Button>}
        </div>
        {estado !== "vigente" && <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">{avisosPublicidad[estado]}</p>}
        {vista && provisional && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
            <div role="status">
              <p className="font-semibold">Vista previa provisional</p>
              <p>Fotografías pendientes en el catálogo: {vista.faltantes.join(", ")}.</p>
              <p>La descarga se habilitará cuando se puedan cargar todas las fotografías.</p>
            </div>
            <Button type="button" variant="outline" onClick={reintentar}>Reintentar fotografías</Button>
          </div>
        )}
        {paginas > 1 && (
          <nav aria-label="Páginas de la publicidad" className="flex flex-wrap items-center justify-center gap-3 text-sm">
            <Button type="button" variant="outline" disabled={pagina <= 1} onClick={() => irAPagina(pagina - 1)}>Anterior</Button>
            <span>Página {pagina} de {paginas}</span>
            <Button type="button" variant="outline" disabled={pagina >= paginas} onClick={() => irAPagina(pagina + 1)}>Siguiente</Button>
          </nav>
        )}
        <div className="grid min-w-0 place-items-center rounded-lg bg-muted/50 p-2 sm:p-4">
          <div aria-busy={!vista && !error} className="grid aspect-[3/4] w-full max-w-[45rem] place-items-center">
            {vista ? (
              <Image unoptimized src={vista.url} width={dimensionesPublicidad.ancho} height={dimensionesPublicidad.alto}
                alt={`${nombre}, versión ${numero}, página ${pagina} de ${paginas}`}
                className="h-auto w-full" />
            ) : error ? (
              <div className="space-y-3 px-4 text-center">
                <p role="alert" className="text-sm text-destructive">{error}</p>
                <Button type="button" variant="outline" onClick={reintentar}>Reintentar vista previa</Button>
              </div>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">Generando vista previa…</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
