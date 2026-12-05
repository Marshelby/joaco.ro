"use client";

import { createContext, useContext, useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react";
import type { EdicionPedidoRecibido } from "@/app/(admin)/admin/pedidos/nuevo/actions";
import type { CrearPedidoAdministrativoParametros } from "@/lib/admin/pedido-borrador";

export type IntentoPedido =
  | { tipo: "crear"; parametros: CrearPedidoAdministrativoParametros }
  | { tipo: "aceptar"; id: string; version: string; cambios: EdicionPedidoRecibido | null };

export const OrderDraftContext = createContext<{
  identidad: string;
  campos: Record<string, unknown>;
  restaurado: boolean;
  guardarCampo: (campo: string, valor: unknown) => void;
  intento: IntentoPedido | null;
  guardarIntento: (intento: IntentoPedido | null) => void;
  validarOrigen: (soloIdentidad?: boolean) => Promise<void>;
  iniciarOperacion: () => () => void;
  reiniciarCampos: () => boolean;
} | null>(null);

export function useOrderDraft() {
  const borrador = useContext(OrderDraftContext);
  if (!borrador) throw new Error("El asistente requiere un borrador administrativo.");
  return borrador;
}

export function useOrderDraftField<T>(campo: string, inicial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const { campos, guardarCampo } = useOrderDraft();
  const [valor, setValor] = useState<T>(() => Object.hasOwn(campos, campo)
    ? campos[campo] as T
    : typeof inicial === "function" ? (inicial as () => T)() : inicial);
  const actual = useRef(valor);
  // Guardar en el evento que cambia el dato, incluso si el navegador sale
  // antes de que React ejecute efectos o agrupe las actualizaciones.
  const actualizar = useCallback<Dispatch<SetStateAction<T>>>((cambio) => {
    const siguiente = typeof cambio === "function" ? (cambio as (previo: T) => T)(actual.current) : cambio;
    if (Object.is(actual.current, siguiente)) return;
    actual.current = siguiente;
    guardarCampo(campo, siguiente);
    setValor(siguiente);
  }, [campo, guardarCampo]);
  return [valor, actualizar];
}
