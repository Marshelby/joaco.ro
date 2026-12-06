"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { ROUTES } from "@/config/routes";
import { CartTrigger } from "@/components/navigation/cart-trigger";
import { MainNavigation } from "@/components/navigation/main-navigation";
import { MobileNavigation } from "@/components/navigation/mobile-navigation";
import { Container } from "@/components/layout/container";
import { Logo } from "@/components/shared/logo";
import { PUBLIC_ACCOUNT_NAVIGATION, PUBLIC_NAVIGATION } from "@/mocks/navigation";
import type { NavigationItem } from "@/types/navigation";

export function PublicHeader({ account, accountName }: { account: ReactNode; accountName: string | null }) {
  const pathname = usePathname();
  const [showPromotions, setShowPromotions] = useState(false);
  const authenticated = accountName !== null;

  useEffect(() => {
    let request: AbortController | undefined;

    async function refreshPromotions() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch("/api/promociones/disponibilidad", {
          cache: "no-store",
          signal: controller.signal,
        });
        const available = response.ok && (await response.json()).disponible === true;
        if (!controller.signal.aborted) setShowPromotions(available);
      } catch {
        if (!controller.signal.aborted) setShowPromotions(false);
      }
    }

    void refreshPromotions();
    window.addEventListener("focus", refreshPromotions);
    return () => {
      request?.abort();
      window.removeEventListener("focus", refreshPromotions);
    };
  }, [pathname]);

  const items: NavigationItem[] = [...PUBLIC_NAVIGATION];
  if (showPromotions) items.push({ label: "Promociones", href: ROUTES.promotions, icon: "catalog" });
  const mobileItems: NavigationItem[] = authenticated
    ? [...items, { label: "Mi cuenta", description: accountName, href: ROUTES.account, icon: "account" }]
    : [...items, ...PUBLIC_ACCOUNT_NAVIGATION];

  return (
    <header className="max-w-full overflow-x-clip border-b border-border bg-background">
      <Container className="flex min-h-[4.5rem] w-full min-w-0 max-w-full items-center gap-2 overflow-hidden md:overflow-visible">
        <Logo wordmark="HIDROPONÍA" className="min-w-0 flex-1 truncate rounded-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50 md:flex-none" />
        <MainNavigation items={items} />
        <div className="ml-auto flex min-w-0 max-w-full shrink-0 flex-nowrap items-center gap-1">
          {account}
          <CartTrigger />
          <MobileNavigation items={mobileItems} label="Navegación principal" title="Navegación" authenticated={authenticated} className="md:hidden" />
        </div>
      </Container>
    </header>
  );
}
