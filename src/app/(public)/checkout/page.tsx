import type { Metadata } from "next";

import { CheckoutContent, type DireccionCheckout, type EstadoCuentaCheckout } from "@/components/checkout/checkout-content";
import { Container } from "@/components/layout/container";
import { ensureCurrentCustomerAccount, esErrorClienteInactivo } from "@/lib/account/ensure-customer-account";
import { obtenerFechasEntregaDisponibles } from "@/lib/delivery-availability";
import { crearClienteSupabaseServidor } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Checkout" };

type DireccionFila = Omit<DireccionCheckout, "latitud" | "longitud"> & {
  latitud: number | string | null;
  longitud: number | string | null;
};

function checkoutSinCuenta(estadoCuenta: EstadoCuentaCheckout) {
  return <Container className="py-8 sm:py-12 lg:py-16"><CheckoutContent cliente={null} direcciones={[]} fechasEntrega={[]} estadoCuenta={estadoCuenta} /></Container>;
}

export default async function CheckoutPage() {
  const supabase = await crearClienteSupabaseServidor();
  const { data: sesion } = await supabase.auth.getUser();
  if (!sesion.user) return checkoutSinCuenta("guest");

  let cuenta;
  try {
    cuenta = await ensureCurrentCustomerAccount();
  } catch (error) {
    return checkoutSinCuenta(esErrorClienteInactivo(error) ? "inactive_customer" : "account_error");
  }

  if (cuenta.rol === "admin") return checkoutSinCuenta("admin");
  if (!cuenta.clienteActivo || !cuenta.clienteId) return checkoutSinCuenta("inactive_customer");

  const { data: cliente, error } = await supabase
    .from("clientes")
    .select("id,nombre,telefono,email")
    .eq("id", cuenta.clienteId)
    .eq("activo", true)
    .maybeSingle();

  if (error || !cliente) return checkoutSinCuenta("account_error");

  const { data: direcciones, error: errorDirecciones } = await supabase
    .from("direcciones_cliente")
    .select("ambito,id,nombre,destinatario,direccion,comuna,latitud,longitud,zonas_entrega(nombre)")
    .eq("cliente_id", cliente.id)
    .eq("ambito", "personal").eq("activa", true)
    .order("es_principal", { ascending: false })
    .order("fecha_creacion", { ascending: true });

  if (errorDirecciones) throw errorDirecciones;
  const addresses = ((direcciones as unknown as DireccionFila[] | null) ?? []).filter((address) => address.ambito === "personal").map((address) => ({ ...address, latitud: address.latitud === null ? null : Number(address.latitud), longitud: address.longitud === null ? null : Number(address.longitud) }));
  const fechasEntrega = (await obtenerFechasEntregaDisponibles()).slice(0, 3);
  return <Container className="py-8 sm:py-12 lg:py-16"><CheckoutContent key={`${sesion.user.id}:${cliente.id}`} cliente={{ ...cliente, usuarioId: sesion.user.id }} direcciones={addresses} fechasEntrega={fechasEntrega} estadoCuenta="active_customer" /></Container>;
}
