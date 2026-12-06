import { ArrowRight } from "lucide-react";

import { ErrorState } from "@/components/feedback/error-state";
import { SectionTitle } from "@/components/home/section-title";
import { NavigationLink } from "@/components/navigation/navigation-link";
import { PromotionCard } from "@/components/promotions/promotion-card";
import { PromotionCarousel } from "@/components/promotions/promotion-carousel";
import { actionLinkVariants } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { getStorefrontPromotions } from "@/lib/storefront-promotions";

export async function HomePromotions() {
  const promotions = await getStorefrontPromotions();

  if (promotions?.length === 0) return null;

  return (
    <section aria-label="Promociones" className="space-y-4 sm:space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <SectionTitle title="Promociones" />
        {promotions && (
          <NavigationLink
            href={ROUTES.promotions}
            prefetch={false}
            className={actionLinkVariants({ variant: "secondary", className: "gap-2" })}
          >
            Ver promociones
            <ArrowRight aria-hidden="true" className="size-4" />
          </NavigationLink>
        )}
      </div>
      {promotions === null ? (
        <ErrorState title="No pudimos cargar las promociones" description="Inténtalo nuevamente en unos momentos." />
      ) : promotions.length === 1 ? (
        <PromotionCard promotion={promotions[0]} featured />
      ) : (
        <PromotionCarousel slides={promotions.map((promotion) => (
          <PromotionCard promotion={promotion} featured />
        ))} />
      )}
    </section>
  );
}
