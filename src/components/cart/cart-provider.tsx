"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { promotionCartEnabled } from "@/config/promotion-checkout";
import { adjustCartQuantity, getCartLineSubtotal, getCartQuantityMinimum, isFractionalKgItem, isValidCartQuantity, roundQuantity } from "@/lib/cart-quantity";
import {
  calcularPromocion, compararVersiones, consultarVersionesPromocionales, cotizarCarritoMixto,
  excedeTotalComercial, expandirComponentes, lineaPromocional, MAX_LINEAS_COMERCIALES,
  revisarPromocion, versionPublicaId, type EstadoPromocional, type LineaPromocional, type VersionPromocional,
} from "@/lib/cart-promotions";
import type { CartItem, CartLine, CartProductInput } from "@/types/cart";

const STORAGE_KEY = "hidro-leufu-cart-v1";

function nuevaRevisionSeleccion() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}

type CartState = {
  items: CartItem[];
  promociones: LineaPromocional[];
  carritoId: string | null;
  revisionConfirmada: string | null;
  revisionRetiros: string | null;
  revisionCheckout: string | null;
};
export type ModoCargaCarrito = "fusionar" | "reemplazar";
type LineaCargaCarrito = { item: CartProductInput; cantidad: number };
export type ResultadoCargaCarrito = {
  agregadas: number;
  fusionadas: number;
  omitidas: number;
};
type PromocionCargaCarrito = { version: VersionPromocional; unidades: number };
type ResultadoRepeticionCarrito =
  | { estado: "cargado"; resultado: ResultadoCargaCarrito }
  | { estado: Exclude<ResultadoPromocion, "vigente"> | "sin_lineas"; nombre?: string };

type CartAction =
  | { type: "add"; item: CartProductInput; cantidad?: number }
  | { type: "increment"; productoId: string; presentacionId: string }
  | { type: "decrement"; productoId: string; presentacionId: string }
  | { type: "set-quantity"; productoId: string; presentacionId: string; cantidad: number }
  | { type: "remove"; productoId: string; presentacionId: string };

const initialState: CartState = {
  items: [], promociones: [], carritoId: null, revisionConfirmada: null, revisionRetiros: null, revisionCheckout: null,
};

function sameItem(item: CartItem, productoId: string, presentacionId: string) {
  return item.productoId === productoId && item.presentacionId === presentacionId;
}

function cargarLineasEnEstado(actuales: readonly CartItem[], lineas: readonly LineaCargaCarrito[], modo: ModoCargaCarrito) {
  const items = modo === "reemplazar" ? [] : [...actuales];
  let agregadas = 0;
  let fusionadas = 0;
  let omitidas = 0;

  for (const linea of lineas) {
    if (!isValidCartQuantity(linea.item, linea.cantidad)) {
      omitidas += 1;
      continue;
    }

    const index = items.findIndex((item) => sameItem(item, linea.item.productoId, linea.item.presentacionId));
    if (index === -1) {
      items.push({ ...linea.item, cantidad: linea.cantidad });
      agregadas += 1;
      continue;
    }

    const suma = items[index].cantidad + linea.cantidad;
    const cantidadFusionada = isFractionalKgItem(linea.item) ? roundQuantity(suma) : suma;
    if (!isValidCartQuantity(linea.item, cantidadFusionada)) {
      omitidas += 1;
      continue;
    }

    items[index] = { ...linea.item, cantidad: cantidadFusionada };
    fusionadas += 1;
  }

  return { items, resultado: { agregadas, fusionadas, omitidas } satisfies ResultadoCargaCarrito };
}

function reducirProductos(state: Pick<CartState, "items">, action: CartAction): Pick<CartState, "items"> {
  if (action.type === "add") {
    const existing = state.items.find((item) => sameItem(item, action.item.productoId, action.item.presentacionId));
    return existing
      ? { items: state.items.map((item) => {
        if (!sameItem(item, action.item.productoId, action.item.presentacionId)) return item;
        if (action.cantidad !== undefined) {
          return isValidCartQuantity(item, action.cantidad) ? { ...item, cantidad: action.cantidad } : item;
        }
        const nextQuantity = adjustCartQuantity(item, item.cantidad, 1);
        return isValidCartQuantity(item, nextQuantity) ? { ...item, cantidad: nextQuantity } : item;
      }) }
      : isValidCartQuantity(action.item, action.cantidad ?? 1)
        ? { items: [...state.items, { ...action.item, cantidad: action.cantidad ?? 1 }] }
        : state;
  }
  if (action.type === "increment") return { items: state.items.map((item) => {
    if (!sameItem(item, action.productoId, action.presentacionId)) return item;
    const nextQuantity = adjustCartQuantity(item, item.cantidad, 1);
    return isValidCartQuantity(item, nextQuantity) ? { ...item, cantidad: nextQuantity } : item;
  }) };
  if (action.type === "decrement") return { items: state.items.flatMap((item) => {
    if (!sameItem(item, action.productoId, action.presentacionId)) return [item];
    const nextQuantity = adjustCartQuantity(item, item.cantidad, -1);
    if (isValidCartQuantity(item, nextQuantity)) return [{ ...item, cantidad: nextQuantity }];
    return item.cantidad === getCartQuantityMinimum(item) ? [] : [item];
  }) };
  if (action.type === "set-quantity") return { items: state.items.map((item) => {
    if (!sameItem(item, action.productoId, action.presentacionId)) return item;
    return isValidCartQuantity(item, action.cantidad) ? { ...item, cantidad: action.cantidad } : item;
  }) };
  return { items: state.items.filter((item) => !sameItem(item, action.productoId, action.presentacionId)) };
}

type StoredCartItem = Omit<CartItem, "cantidad"> & { cantidad?: number };

function isStoredCartItem(value: unknown): value is StoredCartItem {
  if (!value || typeof value !== "object") return false;
  const item = value as Partial<StoredCartItem>;
  return typeof item.productoId === "string" && typeof item.slug === "string" && typeof item.presentacionId === "string" && typeof item.nombre === "string" && typeof item.presentacionNombre === "string" && typeof item.unidad === "string" && typeof item.imageFallback === "string" && typeof item.cantidadPresentacion === "number" && Number.isFinite(item.cantidadPresentacion) && typeof item.precioFinalReferencia === "number" && Number.isFinite(item.precioFinalReferencia);
}

function normalizeCartItem(value: unknown): CartItem | null {
  if (!isStoredCartItem(value)) return null;
  const cantidad = value.cantidad ?? 1;
  if (!isValidCartQuantity(value, cantidad)) return null;
  return { ...value, cantidad };
}


function leerCarrito(texto: string | null): CartState {
  if (texto === null) return initialState;
  const datos: unknown = JSON.parse(texto);
  if (Array.isArray(datos)) {
    return { ...initialState, items: datos.map(normalizeCartItem).filter((item) => item !== null) };
  }
  if (!datos || typeof datos !== "object" || !("version" in datos) || datos.version !== 2
    || !("lineas" in datos) || !Array.isArray(datos.lineas)) throw new Error("Formato de carrito incompatible");

  const items: CartItem[] = [];
  const promociones: LineaPromocional[] = [];
  const ids = new Set<string>();
  for (const valor of datos.lineas) {
    if (valor?.tipo === "producto") {
      const item = normalizeCartItem(valor.item);
      if (!item) throw new Error("Producto persistido inválido");
      items.push(item);
    } else {
      const linea = lineaPromocional.parse(valor);
      const id = linea.version.version_publica_id;
      if (ids.has(id)) throw new Error("Versión promocional duplicada");
      ids.add(id);
      promociones.push(linea);
    }
  }
  const revisionRetiros = "revisionRetiros" in datos && typeof datos.revisionRetiros === "string" ? datos.revisionRetiros : null;
  const revisionCheckout = "revisionCheckout" in datos && typeof datos.revisionCheckout === "string" ? datos.revisionCheckout : null;
  const carritoId = "carritoId" in datos && typeof datos.carritoId === "string" ? datos.carritoId : null;
  const revisionConfirmada = "revisionConfirmada" in datos && typeof datos.revisionConfirmada === "string" ? datos.revisionConfirmada : null;
  return { items, promociones, carritoId, revisionConfirmada, revisionRetiros, revisionCheckout };
}

function obtenerLineas(state: CartState): CartLine[] {
  return [...state.items.map((item) => ({ tipo: "producto", item } as const)), ...state.promociones];
}

function serializarCarrito(state: CartState, formatoAnterior = false) {
  return JSON.stringify({
    version: 2, revisionRetiros: state.revisionRetiros, revisionCheckout: state.revisionCheckout,
    lineas: obtenerLineas(state),
    ...(formatoAnterior ? {} : { carritoId: state.carritoId, revisionConfirmada: state.revisionConfirmada }),
  });
}

type RevisionCompartida = { actual: string; anterior: string; carritoId: string | null };
type CoordinarCheckout = <T>(operacion: (revision: RevisionCompartida, limpiar: () => boolean) => T) => Promise<T>;

type Mutacion = (estado: CartState) => CartState;

function conBloqueoCarrito<T>(operacion: () => T): Promise<T> {
  if (navigator.locks) return navigator.locks.request(STORAGE_KEY, operacion);

  // Una transacción de escritura serializa la sección crítica entre pestañas.
  // La selección sigue viviendo íntegramente en localStorage.
  return new Promise<T>((resolve, reject) => {
    const apertura = indexedDB.open(STORAGE_KEY, 1);
    apertura.onupgradeneeded = () => { apertura.result.createObjectStore("bloqueo"); };
    let bloqueado = false;
    apertura.onblocked = () => {
      bloqueado = true;
      reject(new Error("No se pudo abrir el bloqueo del carrito"));
    };
    apertura.onerror = () => reject(apertura.error);
    apertura.onsuccess = () => {
      const db = apertura.result;
      if (bloqueado) {
        db.close();
        return;
      }
      let transaccion: IDBTransaction;
      let turno: IDBRequest;
      try {
        transaccion = db.transaction("bloqueo", "readwrite");
        turno = transaccion.objectStore("bloqueo").get(STORAGE_KEY);
      } catch (error) {
        db.close();
        reject(error);
        return;
      }
      transaccion.onabort = () => { db.close(); reject(transaccion.error); };
      let resultado: T;
      transaccion.oncomplete = () => { db.close(); resolve(resultado); };
      turno.onsuccess = () => {
        try {
          resultado = operacion();
        } catch (error) {
          reject(error);
          transaccion.abort();
        }
      };
    };
  });
}

function useCartPersistence() {
  const [state, setState] = useState(initialState);
  const [isHydrated, setIsHydrated] = useState(false);
  const [errorAlmacenamiento, setErrorAlmacenamiento] = useState(false);
  const base = useRef({ texto: null as string | null, carrito: initialState });
  const actual = useRef(initialState);
  const pendientes = useRef<Mutacion[]>([]);
  const hidratado = useRef(false);

  const publicar = useCallback((carrito: CartState) => {
    actual.current = carrito;
    setState(carrito);
  }, []);

  const sincronizar = useCallback(() => {
    try {
      const texto = window.localStorage.getItem(STORAGE_KEY);
      if (texto !== base.current.texto) {
        base.current = { texto, carrito: leerCarrito(texto) };
        publicar(pendientes.current.reduce((carrito, aplicar) => aplicar(carrito), base.current.carrito));
      }
      return true;
    } catch {
      setErrorAlmacenamiento(true);
      return false;
    }
  }, [publicar]);

  const guardar = useCallback(() => {
    if (!sincronizar()) return false;
    try {
      if (pendientes.current.length) {
        const carrito = { ...actual.current, carritoId: actual.current.carritoId ?? nuevaRevisionSeleccion() };
        const texto = serializarCarrito(carrito);
        window.localStorage.setItem(STORAGE_KEY, texto);
        base.current = { texto, carrito };
        publicar(carrito);
        pendientes.current = [];
      }
      setErrorAlmacenamiento(false);
      return true;
    } catch {
      setErrorAlmacenamiento(true);
      return false;
    }
  }, [publicar, sincronizar]);

  const aplicar = useCallback((mutacion: Mutacion) => {
    if (!hidratado.current) return;
    sincronizar();
    const revisionCheckout = nuevaRevisionSeleccion();
    const aplicarConRevision: Mutacion = (carrito) => {
      const siguiente = mutacion(carrito);
      return siguiente === carrito ? carrito : { ...siguiente, revisionCheckout };
    };
    const siguiente = aplicarConRevision(actual.current);
    if (siguiente === actual.current) return;
    pendientes.current.push(aplicarConRevision);
    publicar(siguiente);
    void conBloqueoCarrito(guardar).catch(() => setErrorAlmacenamiento(true));
  }, [guardar, publicar, sincronizar]);

  useEffect(() => {
    sincronizar();
    hidratado.current = true;
    setIsHydrated(true);

    function recuperar(evento?: StorageEvent) {
      if (evento && evento.key !== null && evento.key !== STORAGE_KEY) return;
      void conBloqueoCarrito(guardar).catch(() => setErrorAlmacenamiento(true));
    }
    const alVolver = () => recuperar();
    window.addEventListener("storage", recuperar);
    window.addEventListener("focus", alVolver);
    window.addEventListener("pageshow", alVolver);
    return () => {
      window.removeEventListener("storage", recuperar);
      window.removeEventListener("focus", alVolver);
      window.removeEventListener("pageshow", alVolver);
    };
  }, [guardar, sincronizar]);

  const snapshot = useCallback(() => {
    const disponible = hidratado.current && sincronizar();
    return { carrito: actual.current, disponible };
  }, [sincronizar]);

  const persistir = useCallback((carrito: CartState) => {
    try {
      const texto = serializarCarrito(carrito);
      window.localStorage.setItem(STORAGE_KEY, texto);
      base.current = { texto, carrito };
      publicar(carrito);
      setErrorAlmacenamiento(false);
      return true;
    } catch {
      setErrorAlmacenamiento(true);
      return false;
    }
  }, [publicar]);

  const coordinarCheckout = useCallback<CoordinarCheckout>((operacion) =>
    conBloqueoCarrito(() => {
      if (!hidratado.current || !guardar()) throw new Error("Carrito compartido no disponible");
      const carrito = actual.current;
      const revision = {
        actual: serializarCarrito(carrito),
        anterior: serializarCarrito(carrito, true),
        carritoId: carrito.carritoId,
      };
      return operacion(revision, () => persistir({
        ...initialState,
        carritoId: carrito.carritoId,
        revisionCheckout: nuevaRevisionSeleccion(),
        revisionRetiros: carrito.revisionRetiros,
        revisionConfirmada: carrito.revisionCheckout ?? carrito.carritoId,
      }));
    }), [guardar, persistir]);

  // Asigna identidad a las selecciones persistidas antes de Fase 14.1, bajo el mismo bloqueo.
  useEffect(() => {
    if (!isHydrated || state.carritoId || (!state.items.length && !state.promociones.length)) return;
    void conBloqueoCarrito(() => {
      if (!guardar()) return;
      const carrito = actual.current;
      if (carrito.carritoId || (!carrito.items.length && !carrito.promociones.length)) return;
      persistir({ ...carrito, carritoId: nuevaRevisionSeleccion() });
    }).catch(() => setErrorAlmacenamiento(true));
  }, [guardar, isHydrated, persistir, state]);

  return { state, isHydrated, errorAlmacenamiento, aplicar, snapshot, guardar, publicar, pendientes, persistir, coordinarCheckout };
}

export const mensajeContratoAntiguo = "Las promociones de tu carrito se conservan. El envío de estos pedidos aún no está habilitado.";

type ResultadoPromocion = EstadoPromocional | "promociones_deshabilitadas" | "seleccion_modificada" | "almacenamiento";

function subtotalMixto(state: CartState) {
  let subtotal = BigInt(0);
  for (const item of state.items) {
    const importe = getCartLineSubtotal(item);
    if (!Number.isSafeInteger(importe) || importe < 0) return null;
    subtotal += BigInt(importe);
  }
  return state.promociones.reduce((total, linea) => total + calcularPromocion(linea).subtotal, subtotal);
}

function incidenciaMixta(state: CartState): "inconsistencia_monetaria" | "limite_excedido" | null {
  const subtotal = subtotalMixto(state);
  if (subtotal === null) return "inconsistencia_monetaria";
  return state.items.length + state.promociones.length > MAX_LINEAS_COMERCIALES || excedeTotalComercial(subtotal)
    ? "limite_excedido" : null;
}

type CartContextValue = {
  items: CartItem[];
  lineas: CartLine[];
  promociones: LineaPromocional[];
  estadosPromociones: ReadonlyMap<string, EstadoPromocional>;
  cantidadTotal: number;
  numeroItems: number;
  totalEstimado: number;
  cotizacionMixta: ReturnType<typeof cotizarCarritoMixto> | null;
  ahorroPromocional: bigint;
  isHydrated: boolean;
  errorAlmacenamiento: boolean;
  salidaAntiguaBloqueada: boolean;
  obtenerItemsParaSalidaAntigua: () => CartItem[] | null;
  carritoId: string | null;
  obtenerRevisionCheckout: () => string | null;
  coordinarCheckout: CoordinarCheckout;
  agregarItem: (item: CartProductInput, cantidadInicial?: number) => void;
  incrementar: (productoId: string, presentacionId: string) => void;
  disminuir: (productoId: string, presentacionId: string) => void;
  setQuantity: (productoId: string, presentacionId: string, cantidad: number) => void;
  eliminar: (productoId: string, presentacionId: string) => void;
  vaciar: () => void;
  cargarRepeticion: (
    productos: readonly LineaCargaCarrito[],
    promociones: readonly PromocionCargaCarrito[],
    modo: ModoCargaCarrito,
    revisionVista: string,
  ) => Promise<ResultadoRepeticionCarrito>;
  obtenerCantidad: (productoId: string, presentacionId: string) => number;
  agregarPromocion: (id: string, unidades?: number) => Promise<ResultadoPromocion>;
  incrementarPromocion: (id: string) => Promise<ResultadoPromocion>;
  disminuirPromocion: (id: string) => void;
  eliminarPromocion: (id: string) => void;
  obtenerComponentesPromocion: (id: string) => ReturnType<typeof expandirComponentes>;
  validarPromociones: () => Promise<boolean>;
};

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const { state, isHydrated, errorAlmacenamiento, aplicar, snapshot, guardar, publicar, pendientes, persistir, coordinarCheckout } = useCartPersistence();
  const [validacion, setValidacion] = useState<{ carrito: CartState; estados: Map<string, EstadoPromocional> } | null>(null);
  const solicitud = useRef(0);

  const validarPromociones = useCallback(async (signal?: AbortSignal) => {
    const { carrito, disponible } = snapshot();
    if (!disponible) return false;
    if (!carrito.promociones.length) return true;
    const numero = ++solicitud.current;
    setValidacion(null);
    const ids = carrito.promociones.map((linea) => linea.version.version_publica_id);
    const estados = new Map<string, EstadoPromocional>();
    try {
      const resultados = await consultarVersionesPromocionales(ids, signal);
      const incidenciaCarrito = incidenciaMixta(carrito);
      for (const linea of carrito.promociones) {
        const id = linea.version.version_publica_id;
        const remoto = resultados.get(id);
        const estado = remoto?.estado === "vigente"
          ? compararVersiones(linea.version, remoto.version) ?? revisarPromocion(linea)
            ?? incidenciaCarrito ?? "vigente"
          : remoto?.estado ?? "red_temporal";
        estados.set(id, estado);
      }
    } catch {
      for (const id of ids) estados.set(id, "red_temporal");
    }
    const vigente = snapshot();
    if (signal?.aborted || numero !== solicitud.current || !vigente.disponible || vigente.carrito !== carrito) return false;
    setValidacion({ carrito, estados });
    return [...estados.values()].every((estado) => estado === "vigente");
  }, [snapshot]);

  useEffect(() => {
    if (!isHydrated || !state.promociones.length) return;
    let controlador: AbortController | undefined;
    function revalidar() {
      controlador?.abort();
      controlador = new AbortController();
      void validarPromociones(controlador.signal);
    }
    revalidar();
    window.addEventListener("online", revalidar);
    window.addEventListener("pageshow", revalidar);
    return () => {
      controlador?.abort();
      window.removeEventListener("online", revalidar);
      window.removeEventListener("pageshow", revalidar);
    };
  }, [isHydrated, state, validarPromociones]);

  const aumentar = useCallback(async (id: string, unidades: number, requiereExistente: boolean): Promise<ResultadoPromocion> => {
    if (!promotionCartEnabled) return "promociones_deshabilitadas";
    if (!versionPublicaId.safeParse(id).success) return "no_encontrada";
    if (!Number.isSafeInteger(unidades) || unidades < 1) return "limite_excedido";

    const inicio = snapshot();
    if (!inicio.disponible) return "almacenamiento";
    const anterior = inicio.carrito.promociones.find((linea) => linea.version.version_publica_id === id);
    if (requiereExistente && !anterior) return "seleccion_modificada";

    try {
      const remoto = (await consultarVersionesPromocionales([id])).get(id);
      if (remoto?.estado !== "vigente") {
        if (anterior) void validarPromociones();
        return remoto?.estado ?? "red_temporal";
      }
      return await conBloqueoCarrito<ResultadoPromocion>(() => {
        const { carrito, disponible } = snapshot();
        if (!disponible) return "almacenamiento";
        const actual = carrito.promociones.find((linea) => linea.version.version_publica_id === id);
        const confirmado = carrito.carritoId === inicio.carrito.carritoId
          && carrito.revisionConfirmada !== null
          && carrito.revisionConfirmada === (inicio.carrito.revisionCheckout ?? inicio.carrito.carritoId)
          && carrito.revisionRetiros === inicio.carrito.revisionRetiros;
        if ((anterior && actual?.revisionSeleccion !== anterior.revisionSeleccion && (actual || !confirmado))
          || (!anterior && carrito.revisionRetiros !== inicio.carrito.revisionRetiros)) return "seleccion_modificada";

        const version = actual?.version ?? anterior?.version ?? remoto.version;
        const nueva: LineaPromocional = {
          tipo: "promocion",
          version,
          revisionSeleccion: actual?.revisionSeleccion ?? nuevaRevisionSeleccion(),
          unidades: (actual?.unidades ?? 0) + unidades,
        };
        if (!Number.isSafeInteger(nueva.unidades)) return "limite_excedido";
        const incidencia = compararVersiones(version, remoto.version) ?? revisarPromocion(nueva);
        if (incidencia) return incidencia;

        const revisionCheckout = nuevaRevisionSeleccion();
        const actualizar: Mutacion = (estado) => {
          // Un aumento pendiente de escritura no puede recrear una línea
          // que fue reducida o eliminada mientras el almacenamiento fallaba.
          const presente = estado.promociones.find((linea) => linea.version.version_publica_id === id);
          if (estado !== carrito && (presente?.unidades !== actual?.unidades
            || presente?.revisionSeleccion !== actual?.revisionSeleccion
            || (!actual && estado.revisionRetiros !== carrito.revisionRetiros))) return estado;
          return {
            ...estado,
            revisionCheckout,
            promociones: presente
              ? estado.promociones.map((linea) => linea === presente ? nueva : linea)
              : [...estado.promociones, nueva],
          };
        };
        const siguiente = actualizar(carrito);
        const incidenciaCarrito = incidenciaMixta(siguiente);
        if (incidenciaCarrito) return incidenciaCarrito;
        pendientes.current.push(actualizar);
        publicar(siguiente);
        return guardar() ? "vigente" : "almacenamiento";
      }).catch((): ResultadoPromocion => "almacenamiento");
    } catch {
      return "red_temporal";
    }
  }, [guardar, pendientes, publicar, snapshot, validarPromociones]);

  const cargarRepeticion = useCallback(async (
    productos: readonly LineaCargaCarrito[],
    seleccion: readonly PromocionCargaCarrito[],
    modo: ModoCargaCarrito,
    revisionVista: string,
  ): Promise<ResultadoRepeticionCarrito> => {
    if (!promotionCartEnabled && seleccion.length) return { estado: "promociones_deshabilitadas" };
    const inicio = snapshot();
    if (!inicio.disponible) return { estado: "almacenamiento" };

    let vigentes: Awaited<ReturnType<typeof consultarVersionesPromocionales>>;
    try {
      vigentes = await consultarVersionesPromocionales([...new Set(seleccion.map(({ version }) => version.version_publica_id))]);
    } catch {
      return { estado: "red_temporal" };
    }

    return conBloqueoCarrito<ResultadoRepeticionCarrito>(() => {
      if (!guardar()) return { estado: "almacenamiento" };
      const { carrito, disponible } = snapshot();
      if (!disponible) return { estado: "almacenamiento" };
      if (modo === "reemplazar" ? serializarCarrito(carrito) !== revisionVista : carrito.revisionRetiros !== inicio.carrito.revisionRetiros) {
        return { estado: "seleccion_modificada" };
      }

      const { items, resultado } = cargarLineasEnEstado(carrito.items, productos, modo);
      const promociones = new Map((modo === "fusionar" ? carrito.promociones : []).map((linea) =>
        [linea.version.version_publica_id, linea] as const));
      const revision = nuevaRevisionSeleccion();
      for (const { version, unidades } of seleccion) {
        const id = version.version_publica_id;
        const vigente = vigentes.get(id);
        if (vigente?.estado !== "vigente") return { estado: vigente?.estado ?? "red_temporal", nombre: version.nombre };
        const previa = promociones.get(id);
        const linea: LineaPromocional = {
          tipo: "promocion",
          version: vigente.version,
          unidades: (previa?.unidades ?? 0) + unidades,
          revisionSeleccion: revision,
        };
        const cambio = compararVersiones(version, vigente.version)
          ?? (previa ? compararVersiones(previa.version, vigente.version) : null);
        const incidencia = cambio ?? revisarPromocion(linea);
        if (incidencia) return { estado: incidencia, nombre: version.nombre };
        promociones.set(id, linea);
        if (previa) resultado.fusionadas += 1;
        else resultado.agregadas += 1;
      }

      if (!resultado.agregadas && !resultado.fusionadas) return { estado: "sin_lineas" };
      const siguiente: CartState = {
        ...carrito,
        carritoId: carrito.carritoId ?? nuevaRevisionSeleccion(),
        items,
        promociones: [...promociones.values()],
        revisionCheckout: revision,
        revisionRetiros: modo === "reemplazar" ? revision : carrito.revisionRetiros,
      };
      const incidencia = siguiente.promociones.length ? incidenciaMixta(siguiente) : null;
      if (incidencia) return { estado: incidencia };
      return persistir(siguiente) ? { estado: "cargado", resultado } : { estado: "almacenamiento" };
    }).catch((): ResultadoRepeticionCarrito => ({ estado: "almacenamiento" }));
  }, [guardar, persistir, snapshot]);

  const value = useMemo<CartContextValue>(() => {
    const cambiaProducto = (accion: CartAction) => {
      const previo = snapshot().carrito;
      aplicar((carrito) => {
        let cambio = accion;
        const confirmado = carrito.carritoId === previo.carritoId
          && carrito.revisionConfirmada !== null
          && carrito.revisionConfirmada === (previo.revisionCheckout ?? previo.carritoId);
        if (accion.type === "add" && carrito !== previo) {
          const coincide = (item: CartItem) => sameItem(item, accion.item.productoId, accion.item.presentacionId);
          if (carrito.revisionRetiros !== previo.revisionRetiros
            || (!confirmado && previo.items.some(coincide) && !carrito.items.some(coincide))) return carrito;
          if (confirmado && accion.cantidad === undefined && previo.items.some(coincide) && !carrito.items.some(coincide)) {
            cambio = { ...accion, cantidad: adjustCartQuantity(accion.item, 0, 1) };
          }
        } else if (accion.type === "increment" && confirmado && carrito.revisionRetiros === previo.revisionRetiros) {
          const coincide = (item: CartItem) => sameItem(item, accion.productoId, accion.presentacionId);
          const producto = previo.items.find(coincide);
          if (producto && !carrito.items.some(coincide)
            && isValidCartQuantity(producto, adjustCartQuantity(producto, producto.cantidad, 1))) {
            cambio = { type: "add", item: producto, cantidad: adjustCartQuantity(producto, 0, 1) };
          }
        }
        const { items } = reducirProductos(carrito, cambio);
        if (items.length === carrito.items.length && items.every((item, indice) =>
          item === carrito.items[indice] || (sameItem(carrito.items[indice], item.productoId, item.presentacionId)
            && item.cantidad === carrito.items[indice].cantidad))) return carrito;
        return { ...carrito, items };
      });
    };
    const editarPromocion = (id: string, reducir: boolean) => {
      const anterior = snapshot().carrito.promociones.find((linea) => linea.version.version_publica_id === id);
      if (!anterior) return;
      const revisionSeleccion = nuevaRevisionSeleccion();
      aplicar((carrito) => {
        const vigente = carrito.promociones.find((linea) => linea.version.version_publica_id === id);
        if (!vigente || vigente.revisionSeleccion !== anterior.revisionSeleccion) return carrito;
        return {
          ...carrito,
          revisionRetiros: revisionSeleccion,
          promociones: carrito.promociones.flatMap((linea) => {
            if (linea !== vigente) return [linea];
            return reducir && linea.unidades > 1 ? [{ ...linea, revisionSeleccion, unidades: linea.unidades - 1 }] : [];
          }),
        };
      });
    };
    const subtotal = state.items.reduce((total, item) => total + getCartLineSubtotal(item), 0);
    const mixto = state.promociones.length ? subtotalMixto(state) : null;
    return {
      items: state.items,
      lineas: obtenerLineas(state),
      promociones: state.promociones,
      estadosPromociones: validacion?.carrito === state ? validacion.estados : new Map(),
      cantidadTotal: state.items.reduce((total, item) => total + item.cantidad, 0)
        + state.promociones.reduce((total, linea) => total + linea.unidades, 0),
      numeroItems: state.items.length + state.promociones.length,
      totalEstimado: subtotal,
      cotizacionMixta: mixto !== null ? cotizarCarritoMixto(mixto) : null,
      ahorroPromocional: state.promociones.reduce((total, linea) => total + calcularPromocion(linea).ahorro, BigInt(0)),
      isHydrated,
      errorAlmacenamiento,
      salidaAntiguaBloqueada: !isHydrated || errorAlmacenamiento || state.promociones.length > 0,
      obtenerItemsParaSalidaAntigua: () => {
        const { carrito, disponible } = snapshot();
        if (carrito.promociones.length) void validarPromociones();
        return disponible && !carrito.promociones.length ? carrito.items : null;
      },
      carritoId: state.carritoId,
      obtenerRevisionCheckout: () => {
        const { carrito, disponible } = snapshot();
        return disponible && carrito === state ? serializarCarrito(carrito) : null;
      },
      coordinarCheckout,
      agregarItem: (item, cantidadInicial) => cambiaProducto({ type: "add", item, cantidad: cantidadInicial }),
      incrementar: (productoId, presentacionId) => cambiaProducto({ type: "increment", productoId, presentacionId }),
      disminuir: (productoId, presentacionId) => cambiaProducto({ type: "decrement", productoId, presentacionId }),
      setQuantity: (productoId, presentacionId, cantidad) => cambiaProducto({ type: "set-quantity", productoId, presentacionId, cantidad }),
      eliminar: (productoId, presentacionId) => cambiaProducto({ type: "remove", productoId, presentacionId }),
      vaciar: () => {
        const revisionRetiros = nuevaRevisionSeleccion();
        aplicar(() => ({ ...initialState, carritoId: revisionRetiros, revisionRetiros }));
      },
      cargarRepeticion,
      obtenerCantidad: (productoId, presentacionId) => state.items.find((item) => sameItem(item, productoId, presentacionId))?.cantidad ?? 0,
      agregarPromocion: (id, unidades = 1) => aumentar(id, unidades, false),
      incrementarPromocion: (id) => aumentar(id, 1, true),
      disminuirPromocion: (id) => editarPromocion(id, true),
      eliminarPromocion: (id) => editarPromocion(id, false),
      obtenerComponentesPromocion: (id) => {
        const linea = state.promociones.find((promocion) => promocion.version.version_publica_id === id);
        return linea ? expandirComponentes(linea) : [];
      },
      validarPromociones,
    };
  }, [aplicar, aumentar, cargarRepeticion, errorAlmacenamiento, isHydrated, coordinarCheckout, snapshot, state, validacion, validarPromociones]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart debe utilizarse dentro de CartProvider.");
  return context;
}
