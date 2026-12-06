"use client";

import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { ROUTES } from "@/config/routes";
import { buttonVariants } from "@/components/ui/button";
import { OrderCustomerNavigation } from "./order-customer-navigation";
import type { OrigenPedido } from "./order-draft-source";

const OrderDraftHost = lazy(() => import("./order-draft-host"));
export type SolicitudAsistente = { origen: OrigenPedido; identidad: string; desdeRuta: boolean };

const AdminOrderContext = createContext<{
  registrar: (identidad: string) => () => void;
  abrir: (origen: OrigenPedido, desdeRuta?: boolean) => void;
} | null>(null);

export function AdminOrderProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [identidad, setIdentidad] = useState<string | null>(null);
  const [solicitud, setSolicitud] = useState<SolicitudAsistente | null>(null);
  const ambitos = useRef(new Map<symbol, string>());
  const registrar = useCallback((usuario: string) => {
    const ambito = Symbol();
    ambitos.current.set(ambito, usuario);
    setIdentidad(usuario);
    return () => {
      ambitos.current.delete(ambito);
      setIdentidad(Array.from(ambitos.current.values()).at(-1) ?? null);
    };
  }, []);
  const abrir = useCallback((origen: OrigenPedido, desdeRuta = false) => {
    const usuario = Array.from(ambitos.current.values()).at(-1);
    if (usuario) setSolicitud({ origen, identidad: usuario, desdeRuta });
  }, []);
  const consumir = useCallback((actual: SolicitudAsistente) => setSolicitud((pendiente) => pendiente === actual ? null : pendiente), []);
  const enAdministracion = pathname === "/admin" || pathname?.startsWith("/admin/");

  return <AdminOrderContext.Provider value={{ registrar, abrir }}>
    {children}
    {enAdministracion && identidad ? <Suspense fallback={null}>
      <OrderDraftHost key={identidad} identidad={identidad} solicitud={solicitud?.identidad === identidad ? solicitud : null} consumir={consumir} />
    </Suspense> : null}
  </AdminOrderContext.Provider>;
}

export function AdminOrderScope({ identidad }: { identidad: string }) {
  const registrar = useContext(AdminOrderContext)?.registrar;
  useLayoutEffect(() => registrar?.(identidad), [registrar, identidad]);
  return null;
}

export function useOpenAdminOrder() {
  const contexto = useContext(AdminOrderContext);
  if (!contexto) throw new Error("Falta el proveedor administrativo de pedidos.");
  return contexto.abrir;
}

export function AdminOrderRoute({ origen }: { origen: OrigenPedido }) {
  const abrir = useOpenAdminOrder();
  const entrada = JSON.stringify(origen);
  const enviada = useRef("");
  useEffect(() => {
    if (enviada.current === entrada) return;
    enviada.current = entrada;
    abrir(origen, true);
  }, [abrir, entrada, origen]);
  return <button type="button" className={buttonVariants()} onClick={() => abrir(origen)}>Abrir asistente de pedidos</button>;
}

export function AdminOrderLink({ href, origen, className, children }: {
  href: string; origen: OrigenPedido; className?: string; children: ReactNode;
}) {
  const abrir = useOpenAdminOrder();
  const detalle = useContext(OrderCustomerNavigation);
  function activar(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    abrir(origen);
    detalle?.cerrar();
  }
  return <a href={href} className={className} onClick={activar}>{children}</a>;
}

export function PromotionOrderLink({ id, versionId }: { id: string; versionId: string }) {
  const href = `${ROUTES.adminNewOrder()}?${new URLSearchParams({ promocion: id, version: versionId })}`;
  return <AdminOrderLink href={href} origen={{ tipo: "promocion", id, versionId }} className={buttonVariants()}>
    Crear pedido
  </AdminOrderLink>;
}
