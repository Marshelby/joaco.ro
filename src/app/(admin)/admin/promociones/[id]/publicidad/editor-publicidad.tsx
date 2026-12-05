"use client";

import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";

import { actionLinkVariants } from "@/components/ui/action-link";
import { Button } from "@/components/ui/button";
import { avisosPublicidad, dimensionesPublicidad, plantillasPublicidad, type IdPlantilla } from "@/lib/admin/publicidad-promociones/opciones";

type EstadoPromocion = keyof typeof avisosPublicidad | "vigente";
type Resultado = { clave: string } & ({ url: string } | { error: string });

const api = "/api/admin/promociones/publicidad";
const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";

async function leerImagen(respuesta: Response, formato: string) {
  if (respuesta.redirected) throw new Error("Vuelve a iniciar sesión con permisos de administración.");
  const tipo = respuesta.headers.get("content-type");
  if (!respuesta.ok || tipo !== formato) {
    const datos = tipo?.includes("application/json") ? await respuesta.json() : null;
    throw new Error(datos?.mensaje ?? "No se pudo cargar la imagen.");
  }
  return respuesta.blob();
}

function TarjetaPlantilla({ id, nombre, elegida, intento, seleccionar, avisar }: {
  id: IdPlantilla;
  nombre: string;
  elegida: boolean;
  intento: number;
  seleccionar: () => void;
  avisar: (id: IdPlantilla, intento: number, disponible: boolean) => void;
}) {
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const clave = `${id}:${intento}`;
  const actual = resultado?.clave === clave ? resultado : null;

  useEffect(() => {
    const control = new AbortController();
    let url: string | undefined;
    async function cargar() {
      try {
        const respuesta = await fetch(`${api}?plantilla=${encodeURIComponent(id)}`, {
          signal: control.signal, cache: "no-store",
        });
        const imagen = await leerImagen(respuesta, "image/webp");
        if (control.signal.aborted) return;
        url = URL.createObjectURL(imagen);
        setResultado({ clave, url });
        avisar(id, intento, true);
      } catch (fallo) {
        if (control.signal.aborted) return;
        setResultado({ clave, error: fallo instanceof Error ? fallo.message : "La plantilla no está disponible." });
        avisar(id, intento, false);
      }
    }
    void cargar();
    return () => {
      control.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [avisar, clave, id, intento]);

  return (
    <label className="block cursor-pointer space-y-2">
      <input type="radio" name="plantilla-publicidad" className="peer sr-only" checked={elegida} onChange={seleccionar} />
      <span className="block overflow-hidden rounded-lg border border-border bg-muted peer-checked:ring-2 peer-checked:ring-primary peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4">
        {actual && "url" in actual ? (
          // Miniatura privada descargada con la sesión administrativa.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={actual.url} alt="" width={216} height={288} className="aspect-[3/4] w-full object-contain" />
        ) : (
          <span role="status" className="grid aspect-[3/4] place-items-center px-2 text-center text-sm text-muted-foreground">
            {actual ? "Miniatura no disponible" : "Cargando plantilla…"}
          </span>
        )}
        <span className="block bg-card px-3 py-2 text-sm font-semibold">{nombre}</span>
      </span>
      {actual && "error" in actual && <span role="alert" className="block text-sm text-destructive">{actual.error}</span>}
    </label>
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
  const [paginacion, setPaginacion] = useState<{ plantilla: IdPlantilla; total: number } | null>(null);
  const [estado, setEstado] = useState(estadoInicial);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [intentoPlantilla, setIntentoPlantilla] = useState(0);
  const [intentoPieza, setIntentoPieza] = useState(0);
  const [disponibilidad, setDisponibilidad] = useState<Partial<Record<IdPlantilla, { intento: number; disponible: boolean }>>>({});
  const registrarDisponibilidad = useCallback((id: IdPlantilla, intento: number, disponible: boolean) => {
    setDisponibilidad((anterior) => ({ ...anterior, [id]: { intento, disponible } }));
  }, []);

  const carga = disponibilidad[plantilla];
  const disponible = carga?.intento === intentoPlantilla ? carga.disponible : null;
  const paginas = paginacion?.plantilla === plantilla ? paginacion.total : 1;
  const cuerpo = JSON.stringify({ id, version, plantilla, pagina });
  const clave = `${intentoPlantilla}:${intentoPieza}:${cuerpo}`;
  const actual = resultado?.clave === clave && disponible ? resultado : null;
  const url = actual && "url" in actual ? actual.url : null;
  const error = actual && "error" in actual ? actual.error : null;

  function irAPagina(destino: number) {
    setPagina(destino);
    setIntentoPieza((i) => i + 1);
  }

  useEffect(() => {
    if (!disponible) return;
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
        if (control.signal.aborted) return;
        const total = Number(respuesta.headers.get("x-paginas-publicidad"));
        if (total > 0) setPaginacion({ plantilla, total });
        const imagen = await leerImagen(respuesta, "image/png");
        if (control.signal.aborted) return;
        const estadoRespuesta = respuesta.headers.get("x-estado-promocion");
        if (estadoRespuesta === "vigente" || estadoRespuesta === "inactiva" || estadoRespuesta === "historica") setEstado(estadoRespuesta);
        recurso = URL.createObjectURL(imagen);
        setResultado({ clave, url: recurso });
      } catch (fallo) {
        if (control.signal.aborted) return;
        setResultado({ clave, error: fallo instanceof Error ? fallo.message : "No se pudo generar la vista previa." });
      }
    }
    void generar();
    return () => {
      control.abort();
      if (recurso) URL.revokeObjectURL(recurso);
    };
  }, [clave, cuerpo, disponible, plantilla]);

  return (
    <div className="space-y-4">
      {estado !== "vigente" && <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">{avisosPublicidad[estado]}</p>}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <fieldset className={panel}>
          <legend className="px-1 text-sm font-semibold">Plantilla gráfica</legend>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(8rem,1fr))] gap-4">
            {plantillasPublicidad.map((opcion) => (
              <TarjetaPlantilla key={opcion.id} {...opcion} intento={intentoPlantilla}
                elegida={plantilla === opcion.id} avisar={registrarDisponibilidad}
                seleccionar={() => { setPlantilla(opcion.id); irAPagina(1); }} />
            ))}
          </div>
          {disponible === false && <Button type="button" variant="outline" onClick={() => setIntentoPlantilla((i) => i + 1)}>Volver a cargar plantilla</Button>}
        </fieldset>

        <section className={panel} aria-labelledby="vista-publicidad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="vista-publicidad" className="font-semibold">Vista previa</h2>
              <p className="text-sm text-muted-foreground">PNG · {dimensionesPublicidad.ancho} × {dimensionesPublicidad.alto} px</p>
            </div>
            {url ? (
              <a className={actionLinkVariants({ className: "gap-2" })} href={url}
                download={`hidro-leufu-${id}-v${numero}-${plantilla}-p${pagina}.png`}>
                <Download aria-hidden="true" className="size-4" /> Descargar PNG
              </a>
            ) : <Button disabled><Download aria-hidden="true" /> Descargar PNG</Button>}
          </div>
          {paginas > 1 && (
            <div className="space-y-2 rounded-lg bg-muted p-3 text-sm">
              <p role="status">La promoción requiere {paginas} imágenes para mostrar todos los componentes con un tamaño legible. Descarga cada página para publicar el pack completo.</p>
              <nav aria-label="Páginas de la publicidad" className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" disabled={pagina <= 1} onClick={() => irAPagina(pagina - 1)}>Anterior</Button>
                <span>Página {pagina} de {paginas}</span>
                <Button type="button" variant="outline" disabled={pagina >= paginas} onClick={() => irAPagina(pagina + 1)}>Siguiente</Button>
              </nav>
            </div>
          )}
          <div className="grid min-h-56 min-w-0 place-items-center rounded-lg bg-muted p-3">
            {url ? (
              // Vista previa y descarga usan el mismo objeto PNG.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={`${nombre}, versión ${numero}, página ${pagina} de ${paginas}`} className="max-h-[75dvh] w-full object-contain" />
            ) : error ? (
              <div className="space-y-3 text-center">
                <p role="alert" className="text-sm text-destructive">{error}</p>
                <Button type="button" variant="outline" onClick={() => setIntentoPieza((i) => i + 1)}>Reintentar vista previa</Button>
              </div>
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {disponible === false ? "La vista previa estará disponible cuando se cargue la plantilla." :
                  disponible ? "Generando vista previa…" : "Cargando plantilla…"}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
