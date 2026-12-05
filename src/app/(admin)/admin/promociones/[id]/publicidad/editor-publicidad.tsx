"use client";

import { useEffect, useState } from "react";
import { Download } from "lucide-react";

import { actionLinkVariants } from "@/components/ui/action-link";
import { Button } from "@/components/ui/button";
import { campoPromocion } from "@/lib/admin/promociones-modelo";
import {
  avisosPublicidad, formatosPublicidad, limiteTextoPublicidad, limiteTituloPublicidad, opcionesIniciales,
  plantillasPublicidad, type OpcionesPublicidad,
} from "@/lib/admin/publicidad-promociones/opciones";

type EstadoPromocion = keyof typeof avisosPublicidad | "vigente";
type Resultado = { clave: string; url: string } | { clave: string; error: string };

const elementos = [
  ["original", "Precio original tachado"],
  ["descuento", "Porcentaje de descuento"],
  ["ahorro", "Ahorro en pesos"],
  ["descripcion", "Descripción publicada"],
  ["contacto", "Invitación de contacto en el sitio"],
] as const;

const panel = "min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5";

export function EditorPublicidad({ id, version, numero, nombre, estadoInicial, total, tieneDescripcion }: {
  id: string;
  version: string;
  numero: number;
  nombre: string;
  estadoInicial: EstadoPromocion;
  total: number;
  tieneDescripcion: boolean;
}) {
  const [opciones, setOpciones] = useState(opcionesIniciales);
  const [estado, setEstado] = useState(estadoInicial);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [intento, setIntento] = useState(0);
  const formato = formatosPublicidad[opciones.formato];
  const restantes = Math.max(0, total - formato[opciones.composicion]);
  const cuerpo = JSON.stringify({ id, version, ...opciones });
  const clave = `${intento}:${cuerpo}`;
  const actual = resultado?.clave === clave ? resultado : null;
  const error = actual && "error" in actual ? actual.error : null;
  const url = actual && "url" in actual ? actual.url : null;

  function cambiar<K extends keyof OpcionesPublicidad>(campo: K, valor: OpcionesPublicidad[K]) {
    setOpciones((previas) => ({ ...previas, [campo]: valor }));
    setIntento((anterior) => anterior + 1);
  }

  useEffect(() => {
    const control = new AbortController();
    let recurso: string | undefined;
    const temporizador = window.setTimeout(async () => {
      try {
        const respuesta = await fetch("/api/admin/promociones/publicidad", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: cuerpo,
          signal: control.signal,
          cache: "no-store",
        });
        const tipo = respuesta.headers.get("content-type");
        if (respuesta.redirected) throw new Error("Vuelve a iniciar sesión con permisos de administración.");
        if (!respuesta.ok || tipo !== "image/png") {
          const datos = tipo?.includes("application/json") ? await respuesta.json() : null;
          throw new Error(datos?.mensaje ?? "No se pudo generar la vista previa.");
        }
        const imagen = await respuesta.blob();
        if (control.signal.aborted) return;
        const estadoRespuesta = respuesta.headers.get("x-estado-promocion");
        if (estadoRespuesta === "vigente" || estadoRespuesta === "inactiva" || estadoRespuesta === "historica") {
          setEstado(estadoRespuesta);
        }
        recurso = URL.createObjectURL(imagen);
        setResultado({ clave, url: recurso });
      } catch (fallo) {
        if (!control.signal.aborted) {
          setResultado({ clave, error: fallo instanceof Error ? fallo.message : "No se pudo generar la vista previa." });
        }
      }
    }, 350);
    return () => {
      window.clearTimeout(temporizador);
      control.abort();
      if (recurso) URL.revokeObjectURL(recurso);
    };
  }, [clave, cuerpo]);

  return (
    <div className="space-y-4">
      {estado !== "vigente" ? (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-medium">
          {avisosPublicidad[estado]}
        </p>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
        <section className={panel} aria-labelledby="opciones-publicidad">
          <h2 id="opciones-publicidad" className="font-semibold">Opciones de la imagen</h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            <label className="space-y-1 text-sm font-medium">
              <span>Formato</span>
              <select className={campoPromocion} value={opciones.formato} onChange={(e) => cambiar("formato", e.target.value as OpcionesPublicidad["formato"])}>
                {Object.entries(formatosPublicidad).map(([id, f]) => <option key={id} value={id}>{f.nombre} · {f.ancho} × {f.alto}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium">
              <span>Plantilla</span>
              <select className={campoPromocion} value={opciones.plantilla} onChange={(e) => cambiar("plantilla", e.target.value as OpcionesPublicidad["plantilla"])}>
                {Object.entries(plantillasPublicidad).map(([id, etiqueta]) => <option key={id} value={id}>{etiqueta}</option>)}
              </select>
            </label>
          </div>
          {total > formato.resumen ? (
            <label className="block space-y-1 text-sm font-medium">
              <span>Composición</span>
              <select className={campoPromocion} value={opciones.composicion} aria-describedby="alcance-publicidad"
                onChange={(e) => cambiar("composicion", e.target.value as OpcionesPublicidad["composicion"])}>
                <option value="resumen">Resumida · {formato.resumen} componentes</option>
                <option value="detalle">Detallada · {Math.min(total, formato.detalle)} componentes</option>
              </select>
              <span id="alcance-publicidad" className="block text-sm font-normal text-muted-foreground">
                {restantes ? `La imagen indicará cuántos componentes adicionales incluye la promoción (${restantes}).` : "La imagen mostrará todos los componentes."}
              </span>
            </label>
          ) : null}
          <label className="block space-y-1 text-sm font-medium">
            <span>Título publicitario</span>
            <input className={campoPromocion} value={opciones.titulo} maxLength={limiteTituloPublicidad}
              placeholder="Usar el nombre de la promoción" onChange={(e) => cambiar("titulo", e.target.value)} />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            <span>Texto comercial breve</span>
            <textarea className={campoPromocion} value={opciones.texto} maxLength={limiteTextoPublicidad}
              rows={2} onChange={(e) => cambiar("texto", e.target.value)} />
          </label>
          <fieldset className="border-t border-border pt-3">
            <legend className="px-1 text-sm font-semibold">Elementos opcionales</legend>
            {elementos.map(([campo, etiqueta]) => (
              <label key={campo} className="flex min-h-11 items-center gap-2.5 text-sm has-disabled:text-muted-foreground">
                <input type="checkbox" checked={opciones[campo]} disabled={campo === "descripcion" && !tieneDescripcion}
                  onChange={(e) => cambiar(campo, e.target.checked)} className="size-4 shrink-0 accent-primary" />
                {etiqueta}
              </label>
            ))}
          </fieldset>
          <p className="text-sm text-muted-foreground">Los precios y cantidades provienen de la versión publicada {numero}.</p>
        </section>

        <section className={panel} aria-labelledby="vista-publicidad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 id="vista-publicidad" className="font-semibold">Vista previa</h2>
              <p className="text-sm text-muted-foreground">PNG · {formato.ancho} × {formato.alto} px</p>
            </div>
            {url ? (
              <a className={actionLinkVariants({ className: "gap-2" })} href={url}
                download={`hidro-leufu-${id}-v${numero}-${opciones.formato}.png`}>
                <Download aria-hidden="true" className="size-4" /> Descargar PNG
              </a>
            ) : <Button disabled><Download aria-hidden="true" /> Descargar PNG</Button>}
          </div>
          <div className="grid min-h-56 min-w-0 place-items-center rounded-lg border border-border bg-muted p-2 sm:p-4">
            {url ? (
              // La URL blob corresponde al PNG completo generado por el servidor.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={`Imagen publicitaria de ${nombre}, versión ${numero}`} className="max-h-[70dvh] w-full object-contain" />
            ) : error ? (
              <div className="space-y-3 p-2 text-center">
                <p role="alert" className="text-sm text-destructive">{error}</p>
                <Button type="button" variant="outline" onClick={() => setIntento((anterior) => anterior + 1)}>Reintentar</Button>
              </div>
            ) : <p role="status" className="text-sm text-muted-foreground">Generando vista previa…</p>}
          </div>
        </section>
      </div>
    </div>
  );
}
