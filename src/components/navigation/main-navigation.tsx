import { NavigationLink } from "@/components/navigation/navigation-link";
import { ROUTES } from "@/config/routes";
import type { NavigationItem } from "@/types/navigation";

export function MainNavigation({ items }: { items: readonly NavigationItem[] }) {
  return (
    <nav className="hidden items-center gap-1 md:flex" aria-label="Navegación principal">
      {items.map((item) => (
        <NavigationLink key={item.href} href={item.href} prefetch={item.href === ROUTES.promotions ? false : undefined} className="rounded-md px-3 py-2 text-sm font-medium text-muted-foreground outline-none transition-[background-color,color,transform] duration-[var(--motion-fast)] ease-[var(--motion-ease-standard)] hover:text-foreground active:translate-y-px focus-visible:ring-3 focus-visible:ring-ring/50" activeClassName="bg-muted text-foreground">
          {item.label}
        </NavigationLink>
      ))}
    </nav>
  );
}
