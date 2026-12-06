"use client";

import Link from "next/link";
import { Banknote, CreditCard, Landmark } from "lucide-react";
import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { crearPedidoCheckout } from "@/app/(public)/checkout/actions";
import { mensajeContratoAntiguo, useCart } from "@/components/cart/cart-provider";
import { GoogleLoginButton } from "@/components/auth/google-login-button";
import { Button } from "@/components/ui/button";
import { FadeIn } from "@/components/ui/fade-in";
import { PendingButton } from "@/components/ui/pending-button";
import { PublicLink } from "@/components/navigation/public-navigation-feedback";
import { ROUTES } from "@/config/routes";
import { hrefConReturnTo } from "@/lib/account/return-to";
import { formatCartQuantity, getCartLineSubtotal, isFractionalKgItem } from "@/lib/cart-quantity";
import { cotizarDespacho } from "@/lib/delivery-pricing";
import { formatCLP } from "@/lib/formatters";
import { PAYMENT_INTENT_OPTIONS, type MetodoPagoPrevisto } from "@/lib/payment-intent";
import type { CartItem } from "@/types/cart";
import type { FechaEntregaDisponible } from "@/types/delivery";

type DireccionCheckout = { ambito: "personal" | "comercial"; id: string; nombre: string | null; destinatario: string | null; direccion: string; comuna: string; region: string | null; referencia: string | null; latitud: number | null; longitud: number | null; zonas_entrega: { nombre: string }[] };
type ClienteCheckout = { nombre: string; telefono: string | null; email: string | null };
export type EstadoCuentaCheckout = "guest" | "admin" | "inactive_customer" | "account_error" | "active_customer";

export function CheckoutContent({ claveIdempotencia, cliente, direcciones: direccionesRecibidas, fechasEntrega, estadoCuenta }: { claveIdempotencia: string; cliente: ClienteCheckout | null; direcciones: readonly DireccionCheckout[]; fechasEntrega: readonly FechaEntregaDisponible[]; estadoCuenta: EstadoCuentaCheckout }) {
  const router = useRouter();
  const { items, totalEstimado, isHydrated, salidaAntiguaBloqueada, errorAlmacenamiento, obtenerItemsParaSalidaAntigua, limpiarProductosConfirmados } = useCart();
  const direcciones = direccionesRecibidas.filter((direccion) => direccion.ambito === "personal");
  const direccionesConUbicacion = direcciones.filter((direccion) => Number.isFinite(direccion.latitud) && Number.isFinite(direccion.longitud));
  const [direccionClienteId, setDireccionClienteId] = useState(direccionesConUbicacion[0]?.id ?? "");
  const [fechaEntrega, setFechaEntrega] = useState("");
  const [metodosPagoPrevistos, setMetodosPagoPrevistos] = useState<MetodoPagoPrevisto[]>([]);
  const [estado, accion, pendiente] = useActionState(crearPedidoCheckout, {});
  const enviados = useRef<CartItem[] | null>(null);
  const [errorCarrito, setErrorCarrito] = useState("");
  const cotizacion = cotizarDespacho(totalEstimado);

  useEffect(() => {
    if (!estado.pedidoId || !enviados.current) return;
    const confirmados = enviados.current;
    enviados.current = null;
    limpiarProductosConfirmados(confirmados);
    router.replace(`${ROUTES.orderConfirmation(estado.pedidoId)}?nuevo=1`);
  }, [estado.pedidoId, router, limpiarProductosConfirmados]);

  const itemsRpc = useMemo(() => salidaAntiguaBloqueada ? [] : items.map((item) => ({ presentacion_id: item.presentacionId, cantidad: item.cantidad })), [items, salidaAntiguaBloqueada]);
  const carritoValido = itemsRpc.length > 0 && itemsRpc.every((item) => item.presentacion_id.trim().length > 0 && Number.isFinite(item.cantidad));
  const opcionesPago = [
    { value: "efectivo" as const, label: "Efectivo", icon: Banknote },
    { value: "transferencia" as const, label: "Transferencia", icon: Landmark },
    { value: "tarjeta" as const, label: "Tarjeta", icon: CreditCard },
  ];

  function alternarMetodoPago(metodo: MetodoPagoPrevisto) {
    setMetodosPagoPrevistos((actuales) => PAYMENT_INTENT_OPTIONS.filter((opcion) => opcion === metodo ? !actuales.includes(opcion) : actuales.includes(opcion)));
  }

  if (!isHydrated) return <p className="text-sm text-muted-foreground">Cargando tu pedido…</p>;

  if (salidaAntiguaBloqueada) return <section><p role="status">{errorAlmacenamiento ? "No pudimos acceder al carrito guardado." : mensajeContratoAntiguo}</p><PublicLink href={ROUTES.cart} className="underline">Volver al carrito</PublicLink></section>;

  if (items.length === 0) {
    return <section className="rounded-2xl border border-dashed border-border bg-card p-8 text-center sm:p-12"><h1 className="text-2xl font-semibold tracking-tight text-foreground">No hay productos para continuar</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Agrega productos al carrito antes de confirmar un pedido.</p><Button render={<PublicLink href={ROUTES.catalog} />} className="mt-6">Ver catálogo</Button></section>;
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
    <form action={accion} onSubmit={(event) => {
      const actual = obtenerItemsParaSalidaAntigua();
      if (actual !== items || pendiente) {
        event.preventDefault();
        setErrorCarrito("El carrito cambió. Revisa tu selección antes de confirmar.");
        return;
      }
      enviados.current = actual;
      setErrorCarrito("");
    }} className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-8">
      <input type="hidden" name="items" value={JSON.stringify(itemsRpc)} />
      <input type="hidden" name="claveIdempotencia" value={claveIdempotencia} />
      <input type="hidden" name="fechaEntrega" value={fechaEntrega} />
      <section className="space-y-6">
        <header><h1 className="text-3xl font-semibold tracking-tight text-foreground">Confirmar pedido</h1><p className="mt-2 text-sm leading-6 text-muted-foreground">Tus precios y disponibilidad se validarán al enviar el pedido.</p></header>
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><h2 className="text-lg font-semibold tracking-tight text-foreground">Cliente</h2><dl className="mt-4 grid gap-3 text-sm sm:grid-cols-3"><div><dt className="text-muted-foreground">Nombre</dt><dd className="mt-1 font-medium text-foreground">{cliente.nombre}</dd></div><div><dt className="text-muted-foreground">Teléfono</dt><dd className="mt-1 text-foreground">{cliente.telefono ?? "Sin teléfono registrado"}</dd></div><div><dt className="text-muted-foreground">Email</dt><dd className="mt-1 break-words text-foreground">{cliente.email ?? "Sin email registrado"}</dd></div></dl></section>
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><h2 className="text-lg font-semibold tracking-tight text-foreground">Dirección de entrega</h2>{direcciones.length > 0 ? <><label htmlFor="direccionClienteId" className="mt-4 block text-sm font-medium text-foreground">Selecciona una dirección</label><select required id="direccionClienteId" name="direccionClienteId" value={direccionClienteId} onChange={(event) => setDireccionClienteId(event.target.value)} className="mt-2 h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring/50"><option value="" disabled>Selecciona una dirección con ubicación marcada</option>{direcciones.map((direccion) => { const tieneUbicacion = Number.isFinite(direccion.latitud) && Number.isFinite(direccion.longitud); return <option key={direccion.id} value={direccion.id} disabled={!tieneUbicacion}>{[direccion.destinatario ?? direccion.nombre, direccion.direccion, direccion.zonas_entrega[0]?.nombre ?? direccion.comuna].filter(Boolean).join(" · ")}{tieneUbicacion ? "" : " — Completa la ubicación antes de usarla"}</option>; })}</select>{direccionesConUbicacion.length === 0 ? <p role="alert" className="mt-3 text-sm leading-6 text-destructive">Completa la ubicación de una dirección antes de confirmar el pedido. <Link href={hrefConReturnTo(ROUTES.accountAddresses, ROUTES.checkout)} className="font-medium underline underline-offset-4">Editar dirección</Link></p> : null}</> : <p className="mt-3 text-sm leading-6 text-destructive">Necesitas una dirección con ubicación marcada para confirmar el pedido. <Link href={hrefConReturnTo(ROUTES.newCustomerAddress, ROUTES.checkout)} className="font-medium underline underline-offset-4">Agregar dirección</Link></p>}</section>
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
        <section className="rounded-xl border border-border bg-card p-4 sm:p-5"><label htmlFor="observacion" className="text-lg font-semibold tracking-tight text-foreground">Observación</label><textarea id="observacion" name="observacion" rows={4} placeholder="Información adicional para revisar el pedido" className="mt-4 w-full rounded-lg border border-input bg-background p-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-3 focus-visible:ring-ring/50" /></section>
      </section>
      <aside className="rounded-2xl border border-border bg-card p-5 sm:p-6 lg:sticky lg:top-6"><h2 className="text-lg font-semibold text-foreground">Resumen del pedido</h2><ul className="mt-4 divide-y divide-border">{items.map((item) => <li key={`${item.productoId}:${item.presentacionId}`} className="py-3 first:pt-0"><div className="flex justify-between gap-3"><div className="min-w-0"><p className="text-sm font-medium text-foreground">{item.nombre}</p><p className="mt-1 text-xs text-muted-foreground">{item.presentacionNombre} · {formatCartQuantity(item, item.cantidad)}</p><p className="mt-1 text-xs text-muted-foreground">{formatCLP(item.precioFinalReferencia)} {isFractionalKgItem(item) ? "por kg" : "por presentación"}</p></div><p className="shrink-0 text-sm font-semibold text-foreground">{formatCLP(getCartLineSubtotal(item))}</p></div></li>)}</ul><dl className="mt-4 space-y-3 border-t border-border pt-4 text-sm"><div className="flex items-center justify-between gap-4"><dt className="text-muted-foreground">Subtotal</dt><dd className="font-medium text-foreground">{formatCLP(cotizacion.subtotal)}</dd></div><div className="flex items-center justify-between gap-4"><dt className="text-muted-foreground">Despacho</dt><dd className="font-medium text-foreground">{cotizacion.costoEntrega > 0 ? formatCLP(cotizacion.costoEntrega) : "Gratis"}</dd></div><div className="flex items-end justify-between gap-4 border-t border-border pt-4"><dt className="font-medium text-muted-foreground">Total estimado</dt><dd><strong className="text-2xl tracking-tight text-foreground">{formatCLP(cotizacion.totalEstimado)}</strong></dd></div></dl><p className="mt-3 text-xs leading-5 text-muted-foreground">El total definitivo se calcula con los precios vigentes al confirmar.</p><PendingButton type="submit" pending={pendiente} pendingLabel="Confirmando…" disabled={!claveIdempotencia || !carritoValido || !direccionClienteId || !fechaEntrega || fechasEntrega.length === 0 || metodosPagoPrevistos.length === 0} className="mt-5 w-full">Confirmar pedido</PendingButton><p aria-live="polite" className="mt-3 text-sm text-destructive">{errorCarrito || estado.error || ""}</p></aside>
    </form>
  );
}
