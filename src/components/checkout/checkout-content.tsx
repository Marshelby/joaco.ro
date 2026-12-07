"use client";

import Link from "next/link";
import { Banknote, CreditCard, Landmark } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";

import { crearPedidoCheckout, type EstadoCrearPedido } from "@/app/(public)/checkout/actions";
import { mensajeContratoAntiguo, useCart } from "@/components/cart/cart-provider";
import { CartPromotionSelections } from "@/components/cart/cart-promotion-selections";
import { CartSummary } from "@/components/cart/cart-summary";
import { GoogleLoginButton } from "@/components/auth/google-login-button";
import { Button } from "@/components/ui/button";
import { FadeIn } from "@/components/ui/fade-in";
import { PendingButton } from "@/components/ui/pending-button";
import { PublicLink } from "@/components/navigation/public-navigation-feedback";
import { promotionCheckoutEnabled } from "@/config/promotion-checkout";
import { ROUTES } from "@/config/routes";
import { hrefConReturnTo } from "@/lib/account/return-to";
import { formatCartQuantity, getCartLineSubtotal, isFractionalKgItem } from "@/lib/cart-quantity";
import { formatCLP } from "@/lib/formatters";
import { PAYMENT_INTENT_OPTIONS, type MetodoPagoPrevisto } from "@/lib/payment-intent";
import type { FechaEntregaDisponible } from "@/types/delivery";

export type DireccionCheckout = {
  ambito: "personal" | "comercial";
  id: string;
  nombre: string | null;
  destinatario: string | null;
  direccion: string | null;
  comuna: string | null;
  latitud: number | null;
  longitud: number | null;
  zonas_entrega: { nombre: string } | null;
};
type ClienteCheckout = { id: string; usuarioId: string; nombre: string; telefono: string | null; email: string | null };
export type EstadoCuentaCheckout = "guest" | "admin" | "inactive_customer" | "account_error" | "active_customer";

type IntentoCheckout = {
  revision: string;
  campos: [string, string][];
  carritoId: string | null;
  clave: string;
  reintentado: boolean;
  legado: boolean;
  resultado?: { pedidoId: string; numeroPedido: string };
};

type ReservaCheckout =
  | { intento: IntentoCheckout }
  | { error: string; recuperar?: string };

const mensajeIncierto = "No pudimos verificar el resultado. Reintenta la misma solicitud.";
const mensajeCoordinacion = "No pudimos coordinar el pedido con el carrito guardado. Intenta nuevamente.";

function esRegistro(valor: unknown): valor is Record<string, unknown> {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

function esCampoCheckout(campo: unknown): campo is [string, string] {
  return Array.isArray(campo) && campo.length === 2
    && typeof campo[0] === "string" && typeof campo[1] === "string";
}

function leerIntento(intento: unknown, formatoAnterior = false): IntentoCheckout {
  if (!esRegistro(intento) || typeof intento.revision !== "string" || !Array.isArray(intento.campos)) {
    throw new Error("Intento guardado inválido");
  }
  const campos: unknown[] = intento.campos;
  if (!campos.every(esCampoCheckout)) throw new Error("Intento guardado inválido");

  const clave = formatoAnterior ? campos.find(([nombre]) => nombre === "claveIdempotencia")?.[1] : intento.clave;
  const { carritoId, reintentado } = intento;
  if (typeof clave !== "string" || !clave || (!formatoAnterior && (typeof reintentado !== "boolean"
    || (typeof carritoId !== "string" && carritoId !== null)))) {
    throw new Error("Intento guardado inválido");
  }

  let resultado: IntentoCheckout["resultado"];
  if (intento.resultado) {
    if (!esRegistro(intento.resultado) || typeof intento.resultado.pedidoId !== "string"
      || typeof intento.resultado.numeroPedido !== "string") {
      throw new Error("Intento guardado inválido");
    }
    resultado = { pedidoId: intento.resultado.pedidoId, numeroPedido: intento.resultado.numeroPedido };
  }
  return {
    revision: intento.revision,
    campos: campos.filter(([nombre]) => nombre !== "claveIdempotencia"),
    clave,
    carritoId: !formatoAnterior && typeof carritoId === "string" ? carritoId : null,
    reintentado: formatoAnterior || reintentado === true,
    legado: formatoAnterior || intento.legado === true,
    resultado,
  };
}

function leerRegistro(clave: string): IntentoCheckout[] {
  const datos: unknown = JSON.parse(localStorage.getItem(clave) ?? "[]");
  if (!Array.isArray(datos)) throw new Error("Registro de checkout inválido");
  return datos.map((intento) => leerIntento(intento));
}

function leerIntentoAnterior(clave: string) {
  const texto = sessionStorage.getItem(clave);
  return texto === null ? null : leerIntento(JSON.parse(texto), true);
}

function compartirIntentoAnterior(
  claveRegistro: string,
  claveAnterior: string,
  cliente: ClienteCheckout,
  revision: { actual: string; anterior: string; carritoId: string | null },
) {
  const registro = leerRegistro(claveRegistro);
  const legado = leerIntentoAnterior(claveAnterior);
  if (!legado) return registro;
  const campos = new Map(legado.campos);
  if (campos.get("clienteId") !== cliente.id
    || (campos.has("usuarioId") && campos.get("usuarioId") !== cliente.usuarioId)) {
    throw new Error("El intento guardado pertenece a otra cuenta");
  }
  if (!registro.some(({ clave }) => clave === legado.clave)) {
    const revisionAnterior: unknown = JSON.parse(revision.anterior);
    const mismaRevision = esRegistro(revisionAnterior) && typeof revisionAnterior.revisionCheckout === "string"
      && revision.anterior === legado.revision;
    registro.push(mismaRevision ? { ...legado, carritoId: revision.carritoId, revision: revision.actual } : legado);
    localStorage.setItem(claveRegistro, JSON.stringify(registro));
  }
  sessionStorage.removeItem(claveAnterior);
  return registro;
}

function obtenerRecuperacion(registro: IntentoCheckout[], revision: string | null, carritoId: string | null) {
  const actual = registro.find((intento) => intento.revision === revision
    || (carritoId !== null && intento.carritoId === carritoId && !intento.resultado))
    ?? registro.find((intento) => !intento.resultado);
  return {
    pendiente: actual?.clave,
    anteriores: registro.filter((intento) => !intento.resultado && intento.clave !== actual?.clave).map(({ clave }) => clave),
  };
}

export function CheckoutContent({ cliente, direcciones: direccionesRecibidas, fechasEntrega, estadoCuenta }: { cliente: ClienteCheckout | null; direcciones: readonly DireccionCheckout[]; fechasEntrega: readonly FechaEntregaDisponible[]; estadoCuenta: EstadoCuentaCheckout }) {
  const router = useRouter();
  const { items, promociones, estadosPromociones, cotizacionMixta, ahorroPromocional, totalEstimado,
    isHydrated, errorAlmacenamiento, carritoId, obtenerRevisionCheckout, coordinarCheckout } = useCart();
  const direcciones = direccionesRecibidas.filter((direccion) => direccion.ambito === "personal");
  const direccionesConUbicacion = direcciones.filter((direccion) => Number.isFinite(direccion.latitud) && Number.isFinite(direccion.longitud));
  const [direccionClienteId, setDireccionClienteId] = useState(direccionesConUbicacion[0]?.id ?? "");
  const [fechaEntrega, setFechaEntrega] = useState("");
  const [observacion, setObservacion] = useState("");
  const [metodosPagoPrevistos, setMetodosPagoPrevistos] = useState<MetodoPagoPrevisto[]>([]);
  const claveIntento = cliente ? `hidro-leufu-checkout-v2:${cliente.usuarioId}:${cliente.id}` : null;
  const claveAnterior = cliente ? `hidro-leufu-checkout:${cliente.id}` : null;
  const [recuperado, setRecuperado] = useState<{ clave: string; pendiente?: string; anteriores?: string[]; error?: string } | null>(null);
  const [estado, accion, pendiente] = useActionState(async (
    anterior: EstadoCrearPedido,
    datos: FormData,
  ): Promise<EstadoCrearPedido> => {
    if (!cliente || !claveIntento || !claveAnterior || anterior.pedidoId) return anterior;

    const reintentar = String(datos.get("reintentar") ?? "");
    const revisionVista = reintentar ? null : obtenerRevisionCheckout();
    const campos: IntentoCheckout["campos"] = [
      ["clienteId", cliente.id],
      ["usuarioId", cliente.usuarioId],
      ["direccionClienteId", String(datos.get("direccionClienteId") ?? "").trim()],
      ["fechaEntrega", String(datos.get("fechaEntrega") ?? "").trim()],
      ["observacion", String(datos.get("observacion") ?? "").trim()],
      ...datos.getAll("metodosPagoPrevistos").map((metodo): [string, string] => ["metodosPagoPrevistos", String(metodo)]),
      ["items", JSON.stringify(items.map((item) => ({ presentacion_id: item.presentacionId, cantidad: item.cantidad })))],
      ["promociones", JSON.stringify(promociones.map((linea) =>
        ({ promocionVersionId: linea.version.version_publica_id, unidades: linea.unidades })))],
    ];

    let enviado = false;
    try {
      const reserva = await coordinarCheckout<ReservaCheckout>((revision) => {
        const registro = compartirIntentoAnterior(claveIntento, claveAnterior, cliente, revision);
        const { pendiente } = obtenerRecuperacion(registro, revisionVista, revision.carritoId);
        const intento = registro.find(({ clave }) => clave === (reintentar || pendiente));
        if (intento && !reintentar && (intento.legado || intento.revision !== revisionVista
          || JSON.stringify(intento.campos) !== JSON.stringify(campos))) {
          return { error: "Ya hay una solicitud guardada con otros datos. Verifica ese pedido antes de continuar.", recuperar: intento.clave };
        }
        if (intento?.resultado) return { intento };
        if (intento) {
          const recuperacion = { ...intento, reintentado: true };
          localStorage.setItem(claveIntento, JSON.stringify([
            ...registro.filter(({ clave }) => clave !== intento.clave), recuperacion,
          ]));
          return { intento: recuperacion };
        }
        if (reintentar) return { error: "El intento guardado ya no está pendiente.", recuperar: pendiente };
        if (!revision.carritoId || revision.actual !== revisionVista) {
          return { error: "El carrito cambió. Revisa tu selección antes de confirmar." };
        }
        if (!carritoValido) return { error: "Revisa las líneas del carrito antes de confirmar." };
        const nuevo: IntentoCheckout = {
          revision: revision.actual, carritoId: revision.carritoId, campos,
          clave: crypto.randomUUID(), reintentado: false, legado: false,
        };
        localStorage.setItem(claveIntento, JSON.stringify([...registro.filter((intento) => !intento.resultado), nuevo]));
        return { intento: nuevo };
      });

      if ("error" in reserva) {
        setRecuperado((actual) => ({ ...actual, clave: claveIntento, pendiente: reserva.recuperar }));
        return { error: reserva.error };
      }
      const { intento } = reserva;
      if (intento.carritoId === carritoId || intento.legado) {
        setRecuperado((actual) => ({ ...actual, clave: claveIntento, pendiente: intento.clave }));
      }

      const solicitud = new FormData();
      for (const [nombre, valor] of intento.campos) solicitud.append(nombre, valor);
      solicitud.set("claveIdempotencia", intento.clave);
      solicitud.set("usuarioId", cliente.usuarioId);
      enviado = !intento.resultado;
      const respuesta: EstadoCrearPedido = intento.resultado ?? await crearPedidoCheckout({}, solicitud);
      if (respuesta.pedidoId && respuesta.numeroPedido) {
        const resultado = { pedidoId: respuesta.pedidoId, numeroPedido: respuesta.numeroPedido };
        const limpiado = await coordinarCheckout((revision, limpiar) => {
          const registro = leerRegistro(claveIntento);
          const vigente = registro.find(({ clave }) => clave === intento.clave);
          const coincide = intento.carritoId !== null && revision.actual === intento.revision;
          if (!vigente) return !coincide;
          localStorage.setItem(claveIntento, JSON.stringify(registro.map((guardado) =>
            guardado === vigente ? { ...vigente, resultado } : guardado)));
          // El recibo persiste antes de intentar limpiar el carrito.
          return !coincide || limpiar();
        }).catch(() => false);
        setRecuperado({ clave: claveIntento, pendiente: limpiado ? undefined : intento.clave });
        router.replace(`${ROUTES.orderConfirmation(resultado.pedidoId)}?nuevo=1${limpiado ? "" : "&carrito=pendiente"}`);
        return { ...resultado, error: limpiado ? undefined : "El carrito guardado sigue pendiente de actualizar." };
      }
      if (respuesta.descartado) {
        const siguiente = await coordinarCheckout((revision) => {
          const registro = leerRegistro(claveIntento);
          const restantes = registro.filter((guardado) => guardado.clave !== intento.clave || guardado.resultado);
          if (restantes.length !== registro.length) localStorage.setItem(claveIntento, JSON.stringify(restantes));
          return obtenerRecuperacion(restantes, revision.actual, revision.carritoId);
        });
        setRecuperado({ clave: claveIntento, ...siguiente });
        return respuesta;
      }
      return { ...respuesta, incierto: true };
    } catch {
      return { incierto: enviado, error: enviado ? mensajeIncierto : mensajeCoordinacion };
    }
  }, {});

  useEffect(() => {
    if (!cliente || !claveIntento || !claveAnterior || !isHydrated) return;
    let vigente = true;

    function mostrar(registro: IntentoCheckout[]) {
      if (vigente && claveIntento) setRecuperado({
        clave: claveIntento,
        ...obtenerRecuperacion(registro, obtenerRevisionCheckout(), carritoId),
      });
    }

    function actualizar(evento: StorageEvent) {
      if (!vigente || !claveIntento || evento.storageArea !== localStorage
        || (evento.key !== null && evento.key !== claveIntento)) return;
      try {
        mostrar(leerRegistro(claveIntento));
      } catch {
        setRecuperado({ clave: claveIntento, error: mensajeCoordinacion });
      }
    }

    window.addEventListener("storage", actualizar);
    void coordinarCheckout((revision) => compartirIntentoAnterior(claveIntento, claveAnterior, cliente, revision))
      .then(() => mostrar(leerRegistro(claveIntento)))
      .catch(() => {
        if (vigente) setRecuperado({ clave: claveIntento, error: mensajeCoordinacion });
      });
    return () => {
      vigente = false;
      window.removeEventListener("storage", actualizar);
    };
  }, [carritoId, claveAnterior, claveIntento, cliente, coordinarCheckout, isHydrated, obtenerRevisionCheckout]);

  const promocional = promociones.length > 0;
  const promocionesValidas = !promocional || (promotionCheckoutEnabled && cotizacionMixta !== null
    && promociones.every((linea) => estadosPromociones.get(linea.version.version_publica_id) === "vigente"));
  const carritoValido = items.length + promociones.length > 0 && promocionesValidas
    && items.every((item) => item.presentacionId.trim().length > 0 && Number.isFinite(item.cantidad));
  const opcionesPago = [
    { value: "efectivo" as const, label: "Efectivo", icon: Banknote },
    { value: "transferencia" as const, label: "Transferencia", icon: Landmark },
    { value: "tarjeta" as const, label: "Tarjeta", icon: CreditCard },
  ];

  function alternarMetodoPago(metodo: MetodoPagoPrevisto) {
    setMetodosPagoPrevistos((actuales) => PAYMENT_INTENT_OPTIONS.filter((opcion) => opcion === metodo ? !actuales.includes(opcion) : actuales.includes(opcion)));
  }

  if (!isHydrated) return <p className="text-sm text-muted-foreground">Cargando tu pedido…</p>;

  if (estado.pedidoId) {
    const confirmacion = `${ROUTES.orderConfirmation(estado.pedidoId)}?nuevo=1${estado.error ? "&carrito=pendiente" : ""}`;
    return <section className="rounded-2xl border border-border bg-card p-6" role="status">
      <h1 className="text-2xl font-semibold">Abriendo la confirmación</h1>
      {estado.error ? <p className="mt-2 text-sm">{estado.error}</p> : null}
      <Button render={<PublicLink href={confirmacion} />} className="mt-5">Ver confirmación del pedido</Button>
    </section>;
  }

  if (claveIntento && recuperado?.clave !== claveIntento) return <p role="status">Cargando tu pedido…</p>;
  if (recuperado?.error) return <p role="alert">{recuperado.error}</p>;

  if (recuperado?.pendiente) {
    return <form action={accion} className="rounded-2xl border border-border bg-card p-6">
      <h1 className="text-2xl font-semibold">{pendiente ? "Confirmando pedido" : "Verificar pedido enviado"}</h1>
      <p className="mt-2 text-sm" aria-live="polite">{pendiente ? "Estamos verificando tu pedido." : estado.error || mensajeIncierto}</p>
      <input type="hidden" name="reintentar" value={recuperado.pendiente} />
      <PendingButton type="submit" pending={pendiente} pendingLabel="Verificando…" className="mt-5">Reintentar el mismo pedido</PendingButton>
    </form>;
  }

  if (errorAlmacenamiento) return <p role="alert">No pudimos acceder al carrito guardado.</p>;

  const anteriores = recuperado?.anteriores ?? [];
  const recuperarAnteriores = anteriores.length ? <section className="mb-6 rounded-xl border border-border bg-card p-4">
      <p className="mb-2 text-sm">Hay solicitudes anteriores pendientes de verificar.</p>
      <form action={accion} className="flex flex-wrap gap-2">
        {anteriores.map((clave, indice) => (
          <PendingButton key={clave} type="submit" name="reintentar" value={clave} pending={pendiente}
            pendingLabel="Verificando…" variant="outline">Verificar solicitud anterior {indice + 1}</PendingButton>
        ))}
      </form>
      {estado.error && !items.length && !promociones.length ? <p role="alert" className="mt-2 text-sm text-destructive">{estado.error}</p> : null}
    </section> : null;

  if (items.length + promociones.length === 0) {
    return <>{recuperarAnteriores}<section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center sm:p-12"><h1 className="text-2xl font-semibold tracking-tight text-foreground">No hay productos para continuar</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Agrega productos al carrito antes de confirmar un pedido.</p><Button render={<PublicLink href={ROUTES.catalog} />} className="mt-6">Ver catálogo</Button></section></>;
  }

  if (estadoCuenta !== "active_customer" || !cliente) {
    if (estadoCuenta === "guest") {
      return <FadeIn><section className="rounded-2xl border border-border bg-card p-8 text-center sm:p-12"><h1 className="text-2xl font-semibold tracking-tight text-foreground">Estás a un paso de completar tu pedido</h1><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">Inicia sesión o crea tu cuenta para continuar. Con Google puedes hacerlo en segundos.</p><div className="mx-auto mt-6 max-w-sm space-y-3"><GoogleLoginButton returnTo={ROUTES.checkout} /><div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Button render={<PublicLink href={hrefConReturnTo("/iniciar-sesion?modo=iniciar", ROUTES.checkout)} />} variant="outline">Iniciar sesión</Button><Button render={<PublicLink href={hrefConReturnTo("/iniciar-sesion?modo=crear", ROUTES.checkout)} />}>Crear cuenta</Button></div></div></section></FadeIn>;
    }
    const mensaje = estadoCuenta === "admin"
      ? "Las cuentas administrativas no están habilitadas para realizar pedidos."
      : estadoCuenta === "inactive_customer"
        ? "Tu cuenta no está habilitada para realizar pedidos. Contacta a Hidro Leufú."
        : "No pudimos preparar tu cuenta para continuar. Intenta nuevamente.";
    return <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center sm:p-12"><h1 className="text-2xl font-semibold tracking-tight text-foreground">No podemos confirmar tu pedido</h1><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{mensaje}</p></section>;
  }

  return (
    <>
    {recuperarAnteriores}
    <form action={accion} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
      <input type="hidden" name="fechaEntrega" value={fechaEntrega} />
      <section className="space-y-6">
        <header><h1 className="text-3xl font-semibold tracking-tight text-foreground">Confirmar pedido</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Tus precios y disponibilidad se validarán al enviar el pedido.</p></header>
        {promocional ? <CartPromotionSelections /> : null}
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><h2 className="text-lg font-semibold tracking-tight text-foreground">Cliente</h2><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-muted-foreground">Nombre</dt><dd className="mt-1 font-medium text-foreground">{cliente.nombre}</dd></div><div><dt className="text-muted-foreground">Teléfono</dt><dd className="mt-1 text-foreground">{cliente.telefono ?? "Sin teléfono registrado"}</dd></div><div><dt className="text-muted-foreground">Email</dt><dd className="mt-1 break-words text-foreground">{cliente.email ?? "Sin email registrado"}</dd></div></dl></section>
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><h2 className="text-lg font-semibold tracking-tight text-foreground">Dirección de entrega</h2>{direcciones.length > 0 ? <><label htmlFor="direccionClienteId" className="mt-4 block text-sm font-medium text-foreground">Selecciona una dirección</label><select required id="direccionClienteId" name="direccionClienteId" value={direccionClienteId} onChange={(event) => setDireccionClienteId(event.target.value)} className="mt-2 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><option value="" disabled>Selecciona una dirección con ubicación marcada</option>{direcciones.map((direccion) => { const tieneUbicacion = Number.isFinite(direccion.latitud) && Number.isFinite(direccion.longitud); return <option key={direccion.id} value={direccion.id} disabled={!tieneUbicacion}>{[direccion.destinatario ?? direccion.nombre, direccion.direccion, direccion.zonas_entrega?.nombre ?? direccion.comuna].filter(Boolean).join(" · ")}{tieneUbicacion ? "" : " — Completa la ubicación antes de usarla"}</option>; })}</select>{direccionesConUbicacion.length === 0 ? <p role="alert" className="mt-3 text-sm leading-6 text-destructive">Completa la ubicación de una dirección antes de confirmar el pedido. <Link href={hrefConReturnTo(ROUTES.accountAddresses, ROUTES.checkout)} className="font-medium underline underline-offset-4">Editar dirección</Link></p> : null}</> : <p className="mt-3 text-sm leading-6 text-destructive">Necesitas una dirección con ubicación marcada para confirmar el pedido. <Link href={hrefConReturnTo(ROUTES.newCustomerAddress, ROUTES.checkout)} className="font-medium underline underline-offset-4">Agregar dirección</Link></p>}</section>
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5" aria-labelledby="fecha-entrega-title"><h2 id="fecha-entrega-title" className="text-lg font-semibold tracking-tight text-foreground">Fecha de entrega</h2><p className="mt-1 text-sm leading-6 text-muted-foreground">Elige un día de entrega habilitado. Para recibir tu pedido el mismo día, debes solicitarlo antes de la hora límite indicada para la fecha, hora America/Santiago.</p>{fechasEntrega.length > 0 ? <div className="mt-4 flex flex-wrap gap-2">{fechasEntrega.map((opcion) => <button key={opcion.fecha} type="button" aria-pressed={fechaEntrega === opcion.fecha} onClick={() => setFechaEntrega(opcion.fecha)} className={`min-h-11 rounded-lg border px-3 py-2 text-left text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50 ${fechaEntrega === opcion.fecha ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background text-foreground hover:bg-muted"}`}><span className="block">{opcion.etiqueta}</span></button>)}</div> : <p role="alert" className="mt-4 text-sm leading-6 text-destructive">No hay fechas de entrega disponibles por ahora.</p>}{fechaEntrega ? <p className="mt-3 text-sm leading-6 text-muted-foreground">{fechasEntrega.find((opcion) => opcion.fecha === fechaEntrega)?.textoCorte}</p> : fechasEntrega.length > 0 ? <p className="mt-3 text-sm text-muted-foreground">Selecciona una fecha para continuar.</p> : null}</section>
        <fieldset className="rounded-xl border border-border bg-card p-4 sm:p-5">
          <legend className="text-lg font-semibold tracking-tight text-foreground">¿Cómo pagarás el día de la entrega?</legend>
          <p className="mt-1 text-sm leading-6 text-muted-foreground">Puedes elegir más de una opción.</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            {opcionesPago.map(({ value, label, icon: Icon }) => {
              const seleccionado = metodosPagoPrevistos.includes(value);
              return <label key={value} className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-lg border p-3 text-sm font-medium outline-none transition-colors focus-within:ring-3 focus-within:ring-ring/50 ${seleccionado ? "border-primary bg-primary/8 text-foreground" : "border-input bg-background text-foreground hover:bg-muted"}`}><input type="checkbox" name="metodosPagoPrevistos" value={value} checked={seleccionado} onChange={() => alternarMetodoPago(value)} className="size-4 accent-primary" /><Icon aria-hidden="true" className="size-5 text-muted-foreground" /><span>{label}</span></label>;
            })}
          </div>
        </fieldset>
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><label htmlFor="observacion" className="text-lg font-semibold tracking-tight text-foreground">Observación</label><textarea id="observacion" name="observacion" value={observacion} onChange={(event) => setObservacion(event.target.value)} rows={4} placeholder="Información adicional para revisar el pedido" className="mt-4 w-full rounded-lg border border-input bg-background p-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50" /></section>
      </section>
      <aside className="rounded-2xl border border-border bg-card p-5 sm:p-6 lg:sticky lg:top-6"><h2 className="text-lg font-semibold text-foreground">Resumen del pedido</h2><ul className="mt-4 divide-y divide-border">{items.map((item) => <li key={`${item.productoId}:${item.presentacionId}`} className="py-3 first:pt-0"><div className="flex justify-between gap-3"><div className="min-w-0"><p className="text-sm font-medium text-foreground">{item.nombre}</p><p className="mt-1 text-xs text-muted-foreground">{item.presentacionNombre} · {formatCartQuantity(item, item.cantidad)}</p><p className="mt-1 text-xs text-muted-foreground">{formatCLP(item.precioFinalReferencia)} {isFractionalKgItem(item) ? "por kg" : "por presentación"}</p></div><p className="shrink-0 text-sm font-semibold text-foreground">{formatCLP(getCartLineSubtotal(item))}</p></div></li>)}</ul>
        {promocional && !cotizacionMixta
          ? <p role="status" className="mt-4 text-sm">Revisa las promociones para calcular el total estimado.</p>
          : <CartSummary subtotal={cotizacionMixta?.subtotal ?? totalEstimado}
              ahorro={cotizacionMixta ? ahorroPromocional : undefined} className="mt-4 border-t border-border pt-4" />}
        {promocional && !promotionCheckoutEnabled ? <p role="status" className="mt-3 text-sm">{mensajeContratoAntiguo}</p> : null}
        <PendingButton type="submit" pending={pendiente} pendingLabel="Confirmando…"
          disabled={!carritoValido || !direccionClienteId || !fechaEntrega || fechasEntrega.length === 0 || metodosPagoPrevistos.length === 0}
          className="mt-5 w-full">Confirmar pedido</PendingButton>
        <p aria-live="polite" className="mt-3 text-sm text-destructive">{estado.error || ""}</p>
      </aside>
    </form>
    </>
  );
}
