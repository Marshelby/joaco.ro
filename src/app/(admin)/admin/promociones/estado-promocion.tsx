"use client";

import { startTransition, useActionState } from "react";

import { Button } from "@/components/ui/button";
import { ConfirmationDialog, useConfirmation } from "@/components/ui/confirmation-dialog";

import { cambiarEstadoPromocion } from "./actions";

export function EstadoPromocion({ id, versionId, revision, numero, nombre, activa }: {
  id: string;
  versionId: string;
  revision: string;
  numero: number;
  nombre: string;
  activa: boolean;
}) {
  const etiqueta = activa ? "Desactivar" : "Activar";
  const confirmacion = useConfirmation();
  const [resultado, accion, pendiente] = useActionState(
    cambiarEstadoPromocion.bind(null, id, versionId, revision, !activa),
    null,
  );

  return (
    <>
      <div className="space-y-2">
        <Button
          type="button"
          variant={activa ? "outline" : "default"}
          disabled={pendiente}
          onClick={(event) => confirmacion.ask(() => startTransition(() => accion()), event.currentTarget)}
          aria-label={pendiente ? undefined : `${etiqueta} promoción ${nombre}`}
          className="w-full sm:w-auto"
        >
          {pendiente ? "Guardando…" : etiqueta}
        </Button>
        {resultado ? (
          <p role={resultado.tipo === "error" ? "alert" : "status"} className={resultado.tipo === "error" ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
            {resultado.mensaje}
          </p>
        ) : null}
      </div>
      <ConfirmationDialog
        confirmation={confirmacion}
        title={`¿${etiqueta} promoción?`}
        description={activa
          ? `«${nombre}» quedará inactiva. Se conservarán su versión ${numero} y los pedidos asociados.`
          : `La versión ${numero} de «${nombre}» quedará activa hasta que la desactives.`}
        confirmLabel={etiqueta}
        destructive={activa}
      />
    </>
  );
}
