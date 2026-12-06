"use client";

import { useEffect, useState } from "react";

import { plantillasPortada, type PlantillaPortada } from "@/lib/admin/publicidad-promociones/portadas";

const endpoint = "/api/admin/promociones/portada";

async function generar(url: string, signal: AbortSignal) {
  const respuesta = await fetch(url, { method: "POST", signal, redirect: "error" });
  if (!respuesta.ok || respuesta.headers.get("Content-Type") !== "image/webp") {
    const error: unknown = await respuesta.json().catch(() => null);
    const mensaje = typeof error === "object" && error !== null &&
      "mensaje" in error && typeof error.mensaje === "string" ? error.mensaje : null;
    throw new Error(mensaje ?? "No se pudo generar la portada.");
  }
  return {
    imagen: await respuesta.blob(),
    dimensiones: respuesta.headers.get("X-Dimensiones-Plantilla"),
  };
}

export function PortadaPublica({ id, version, inicial, errorLectura }: {
  id: string;
  version: string;
  inicial: PlantillaPortada | null;
  errorLectura: boolean;
}) {
  const [plantilla, setPlantilla] = useState<PlantillaPortada>(inicial ?? "superpack1");
  const [guardada, setGuardada] = useState(inicial);
  const [vista, setVista] = useState<{ url: string; ruta: string; dimensiones: string | null }>();
  const [error, setError] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [confirmada, setConfirmada] = useState(false);
  const [intento, setIntento] = useState(0);
  const [miniaturasFallidas, setMiniaturasFallidas] = useState<Partial<Record<PlantillaPortada, boolean>>>({});
  const ruta = `${endpoint}?${new URLSearchParams({ id, version, plantilla })}`;
  const visible = vista?.ruta === ruta ? vista : undefined;

  useEffect(() => {
    const controlador = new AbortController();
    let url: string | undefined;
    const espera = window.setTimeout(async () => {
      try {
        const { imagen, dimensiones } = await generar(ruta, controlador.signal);
        if (controlador.signal.aborted) return;
        url = URL.createObjectURL(imagen);
        setVista({ url, ruta, dimensiones });
      } catch (fallo) {
        if (!controlador.signal.aborted) setError(fallo instanceof Error ? fallo.message : "No se pudo generar la vista previa.");
      }
    }, 180);
    return () => {
      window.clearTimeout(espera);
      controlador.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [ruta, intento]);

  function limpiarVista() {
    setVista(undefined);
    setError("");
    setConfirmada(false);
  }

  function regenerarVista() {
    limpiarVista();
    setIntento((actual) => actual + 1);
  }

  async function establecer() {
    setGuardando(true);
    setConfirmada(false);
    setError("");
    try {
      await generar(`${ruta}&guardar=1`, AbortSignal.timeout(32000));
      setGuardada(plantilla);
      setConfirmada(true);
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo establecer la portada.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="portada-publica">
      <h2 id="portada-publica" className="font-semibold">Portada pública</h2>
      <fieldset disabled={guardando} className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <legend className="mb-2 text-sm">Plantilla para la versión vigente</legend>
        {plantillasPortada.map(({ id: opcion, nombre }) => (
          <label key={opcion} className="flex cursor-pointer flex-col gap-2 rounded-lg border border-border p-2 has-checked:border-primary">
            {miniaturasFallidas[opcion] ? (
              <span className="grid aspect-video place-items-center rounded bg-muted p-2 text-center text-xs">
                Miniatura no disponible
              </span>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- Miniatura privada servida por la ruta administrativa.
              <img src={`${endpoint}?plantilla=${opcion}`} alt="" width={320} height={180}
                className="aspect-video w-full rounded object-contain"
                onError={() => setMiniaturasFallidas((actual) => ({ ...actual, [opcion]: true }))} />
            )}
            <span className="flex items-center gap-2 text-sm">
              <input type="radio" name="plantilla-portada" checked={plantilla === opcion}
                onClick={() => {
                  if (opcion === plantilla) regenerarVista();
                }}
                onChange={() => {
                  limpiarVista();
                  setPlantilla(opcion);
                }} />
              {nombre}
            </span>
          </label>
        ))}
      </fieldset>
      {errorLectura && <p role="status" className="text-sm">La selección guardada no está disponible para consulta.</p>}
      {guardada && <p className="text-sm">Selección guardada · {plantillasPortada.find(({ id: opcion }) => opcion === guardada)?.nombre}</p>}
      {visible ? (
        <figure className="mx-auto max-w-4xl">
          {/* eslint-disable-next-line @next/next/no-img-element -- Vista previa local mediante una URL Blob. */}
          <img src={visible.url} alt="Vista previa de la portada de la promoción" width={1600} height={900}
            className="h-auto w-full rounded-lg border border-border" />
          {visible.dimensiones && <figcaption className="mt-2 text-xs text-muted-foreground">Plantilla original · {visible.dimensiones.replace("x", " × ")} px</figcaption>}
        </figure>
      ) : !error && <p role="status" className="text-sm">Generando vista previa…</p>}
      {error && (
        <div role="alert" className="space-y-2 text-sm">
          <p>{error} La tienda usa la galería si la versión vigente no dispone de portada.</p>
          {!visible && <button type="button" className="underline" onClick={() => {
            setError("");
            setMiniaturasFallidas({});
            setIntento((actual) => actual + 1);
          }}>
            Reintentar vista previa
          </button>}
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={!visible || guardando} onClick={regenerarVista}
          className="rounded-lg border border-border px-4 py-2 text-sm font-semibold disabled:opacity-50">
          Regenerar vista previa
        </button>
        <button type="button" disabled={!visible || guardando} onClick={establecer}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {guardando ? "Guardando…" : guardada === plantilla ? "Guardar nueva portada" : "Establecer portada seleccionada"}
        </button>
      </div>
      {confirmada && <p role="status" className="text-sm">Portada establecida para la versión vigente.</p>}
    </section>
  );
}
