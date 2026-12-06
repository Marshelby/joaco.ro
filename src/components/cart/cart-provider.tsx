"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { adjustCartQuantity, getCartLineSubtotal, getCartQuantityMinimum, isFractionalKgItem, isValidCartQuantity, roundQuantity } from "@/lib/cart-quantity";
import {
  calcularPromocion, compararVersiones, consultarVersionesPromocionales, cotizarCarritoMixto,
  excedeTotalComercial, expandirComponentes, lineaPromocional, MAX_LINEAS_COMERCIALES,
  revisarPromocion, versionPublicaId, type EstadoPromocional, type LineaPromocional,
} from "@/lib/cart-promotions";
import type { CartItem, CartLine, CartProductInput } from "@/types/cart";

const STORAGE_KEY = "hidro-leufu-cart-v1";

function nuevaRevisionSeleccion() {
  return crypto.getRandomValues(new Uint32Array(4)).join("-");
}

type CartState = {
  items: CartItem[];
  promociones: LineaPromocional[];
  revisionRetiros: string | null;
};
export type ModoCargaCarrito = "fusionar" | "reemplazar";
export type LineaCargaCarrito = { item: CartProductInput; cantidad: number };
export type ResultadoCargaCarrito = {
  agregadas: number;
  fusionadas: number;
  omitidas: number;
};
type CartAction =
  | { type: "add"; item: CartProductInput; cantidad?: number }
  | { type: "increment"; productoId: string; presentacionId: string }
  | { type: "decrement"; productoId: string; presentacionId: string }
  | { type: "set-quantity"; productoId: string; presentacionId: string; cantidad: number }
  | { type: "remove"; productoId: string; presentacionId: string };

const initialState: CartState = { items: [], promociones: [], revisionRetiros: null };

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
  return { items, promociones, revisionRetiros };
}

function obtenerLineas(state: CartState): CartLine[] {
  return [...state.items.map((item) => ({ tipo: "producto", item } as const)), ...state.promociones];
}

function serializarCarrito(state: CartState) {
  return JSON.stringify({ version: 2, revisionRetiros: state.revisionRetiros, lineas: obtenerLineas(state) });
}

type Mutacion = (estado: CartState) => CartState;

function conBloqueoCarrito<T>(operacion: () => T): Promise<T> {
  if (navigator.locks) return navigator.locks.request(STORAGE_KEY, operacion);

  // Una transacción de escritura serializa la sección crítica entre pestañas.
  // La selección sigue viviendo íntegramente en localStorage.
  return new Promise<T>((resolve, reject) => {
    const apertura = indexedDB.open(STORAGE_KEY, 1);
    apertura.onupgradeneeded = () => { apertura.result.createObjectStore("bloqueo"); };
    apertura.onerror = () => reject(apertura.error);
    apertura.onsuccess = () => {
      const db = apertura.result;
      const transaccion = db.transaction("bloqueo", "readwrite");
      const turno = transaccion.objectStore("bloqueo").get(STORAGE_KEY);
      transaccion.onabort = () => { db.close(); reject(transaccion.error); };
      transaccion.oncomplete = () => db.close();
      turno.onsuccess = () => {
        try {
          resolve(operacion());
        } catch (error) {
          reject(error);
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
        const texto = serializarCarrito(actual.current);
        window.localStorage.setItem(STORAGE_KEY, texto);
        base.current = { texto, carrito: actual.current };
        pendientes.current = [];
      }
      setErrorAlmacenamiento(false);
      return true;
    } catch {
      setErrorAlmacenamiento(true);
      return false;
    }
  }, [sincronizar]);

  const aplicar = useCallback((mutacion: Mutacion) => {
    if (!hidratado.current) return;
    sincronizar();
    const siguiente = mutacion(actual.current);
    if (siguiente === actual.current) return;
    pendientes.current.push(mutacion);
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

  return { state, isHydrated, errorAlmacenamiento, aplicar, snapshot, guardar, publicar, pendientes };
}

export const mensajeContratoAntiguo = "Las promociones de tu carrito se conservan. El envío de estos pedidos aún no está habilitado.";

type ResultadoPromocion = EstadoPromocional | "seleccion_modificada" | "almacenamiento";

function subtotalMixto(state: CartState) {
  let subtotal = BigInt(0);
  for (const item of state.items) {
    const importe = getCartLineSubtotal(item);
    if (!Number.isSafeInteger(importe) || importe < 0) return null;
    subtotal += BigInt(importe);
  }
  return state.promociones.reduce((total, linea) => total + calcularPromocion(linea).subtotal, subtotal);
}

function incidenciaMixta(state: CartState): EstadoPromocional | null {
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
  limpiarProductosConfirmados: (items: readonly CartItem[]) => void;
  agregarItem: (item: CartProductInput, cantidadInicial?: number) => void;
  incrementar: (productoId: string, presentacionId: string) => void;
  disminuir: (productoId: string, presentacionId: string) => void;
  setQuantity: (productoId: string, presentacionId: string, cantidad: number) => void;
  eliminar: (productoId: string, presentacionId: string) => void;
  vaciar: () => void;
  cargarLineas: (lineas: readonly LineaCargaCarrito[], modo: ModoCargaCarrito) => ResultadoCargaCarrito;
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
  const { state, isHydrated, errorAlmacenamiento, aplicar, snapshot, guardar, publicar, pendientes } = useCartPersistence();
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
        if ((anterior && actual?.revisionSeleccion !== anterior.revisionSeleccion)
          || (!anterior && carrito.revisionRetiros !== inicio.carrito.revisionRetiros)) return "seleccion_modificada";

        const version = actual?.version ?? remoto.version;
        const nueva: LineaPromocional = {
          tipo: "promocion",
          version,
          revisionSeleccion: actual?.revisionSeleccion ?? nuevaRevisionSeleccion(),
          unidades: (actual?.unidades ?? 0) + unidades,
        };
        if (!Number.isSafeInteger(nueva.unidades)) return "limite_excedido";
        const incidencia = compararVersiones(version, remoto.version) ?? revisarPromocion(nueva);
        if (incidencia) return incidencia;

        const actualizar: Mutacion = (estado) => {
          // Un aumento pendiente de escritura no puede recrear una línea
          // que fue reducida o eliminada mientras el almacenamiento fallaba.
          const presente = estado.promociones.find((linea) => linea.version.version_publica_id === id);
          if (estado !== carrito && (presente?.unidades !== actual?.unidades
            || presente?.revisionSeleccion !== actual?.revisionSeleccion
            || (!actual && estado.revisionRetiros !== carrito.revisionRetiros))) return estado;
          return {
            ...estado,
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

  const value = useMemo<CartContextValue>(() => {
    const cambiaProducto = (accion: CartAction) => {
      const previo = snapshot().carrito;
      aplicar((carrito) => {
        if (accion.type === "add" && carrito !== previo) {
          const coincide = (item: CartItem) => sameItem(item, accion.item.productoId, accion.item.presentacionId);
          if ((previo.items.some(coincide) && !carrito.items.some(coincide))
            || carrito.revisionRetiros !== previo.revisionRetiros) return carrito;
        }
        return { ...carrito, ...reducirProductos(carrito, accion) };
      });
    };
    const editarPromocion = (id: string, reducir: boolean) => {
      const anterior = snapshot().carrito.promociones.find((linea) => linea.version.version_publica_id === id);
      if (!anterior) return;
      const revisionSeleccion = nuevaRevisionSeleccion();
      aplicar((carrito) => ({
        ...carrito,
        revisionRetiros: revisionSeleccion,
        promociones: carrito.promociones.flatMap((linea) => {
          if (linea.version.version_publica_id !== id || linea.revisionSeleccion !== anterior.revisionSeleccion) return [linea];
          return reducir && linea.unidades > 1 ? [{ ...linea, revisionSeleccion, unidades: linea.unidades - 1 }] : [];
        }),
      }));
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
      limpiarProductosConfirmados: (items) => aplicar((carrito) => ({
        ...carrito,
        items: carrito.items.filter((item) => !items.some((enviado) => sameItem(item, enviado.productoId, enviado.presentacionId)
          && JSON.stringify(item) === JSON.stringify(enviado))),
      })),
      agregarItem: (item, cantidadInicial) => cambiaProducto({ type: "add", item, cantidad: cantidadInicial }),
      incrementar: (productoId, presentacionId) => cambiaProducto({ type: "increment", productoId, presentacionId }),
      disminuir: (productoId, presentacionId) => cambiaProducto({ type: "decrement", productoId, presentacionId }),
      setQuantity: (productoId, presentacionId, cantidad) => cambiaProducto({ type: "set-quantity", productoId, presentacionId, cantidad }),
      eliminar: (productoId, presentacionId) => cambiaProducto({ type: "remove", productoId, presentacionId }),
      vaciar: () => {
        const revisionRetiros = nuevaRevisionSeleccion();
        aplicar(() => ({ ...initialState, revisionRetiros }));
      },
      cargarLineas: (lineas, modo) => {
        const { carrito } = snapshot();
        const { resultado } = cargarLineasEnEstado(carrito.items, lineas, modo);
        aplicar((actual) => ({ ...actual, items: cargarLineasEnEstado(actual.items, lineas, modo).items }));
        return resultado;
      },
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
  }, [aplicar, aumentar, errorAlmacenamiento, isHydrated, snapshot, state, validacion, validarPromociones]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart debe utilizarse dentro de CartProvider.");
  return context;
}
