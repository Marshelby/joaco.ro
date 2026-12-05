import type { ReactNode } from "react";

import { AdminHeader } from "@/components/layout/admin-header";
import { AdminSidebar } from "@/components/layout/admin-sidebar";
import { AdminSectionTabs } from "@/components/navigation/admin-section-tabs";
import { obtenerResumenChatAdmin } from "@/lib/admin/mensajes";
import { AdminOrderScope } from "@/components/admin/order-draft-provider";
import { obtenerIdentidadAdmin } from "@/lib/admin/sesion";

export default async function AdminLayout({ children, contadorPedidos }: Readonly<{ children: ReactNode; contadorPedidos: ReactNode }>) {
  const { identidad } = await obtenerIdentidadAdmin();
  const { mensajesNoLeidos } = await obtenerResumenChatAdmin();
  return (
    <div className="flex min-h-full flex-1 bg-muted/20">
      <AdminOrderScope identidad={identidad} />
      <AdminSidebar mensajesNoLeidos={mensajesNoLeidos} contadorPedidos={contadorPedidos} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AdminHeader mensajesNoLeidos={mensajesNoLeidos} contadorPedidos={contadorPedidos} />
        <main id="main-content" tabIndex={-1} className="flex-1 p-4 outline-none sm:p-6 lg:p-8">
          <div className="mx-auto w-full max-w-6xl space-y-6">
            <AdminSectionTabs />
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
