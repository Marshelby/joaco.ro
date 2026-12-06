import { ArrowRight } from "lucide-react";

import { ErrorState } from "@/components/feedback/error-state";
import { NavigationLink } from "@/components/navigation/navigation-link";
import { PromotionCard } from "@/components/promotions/promotion-card";
import { PromotionCarousel } from "@/components/promotions/promotion-carousel";
import styles from "@/components/promotions/promotion-heading.module.css";
import { actionLinkVariants } from "@/components/ui/action-link";
import { ROUTES } from "@/config/routes";
import { getStorefrontPromotions } from "@/lib/storefront-promotions";

export async function HomePromotions() {
  const promotions = await getStorefrontPromotions();

  if (promotions?.length === 0) return null;

  return (
    <section aria-label="Promociones" className="space-y-4 sm:space-y-5">
      <header className={styles.heading}>
        <h2 className="text-2xl font-semibold tracking-tight text-primary wrap-anywhere sm:text-3xl">Promociones</h2>
        {promotions && (
          <NavigationLink
            href={ROUTES.promotions}
            prefetch={false}
            className={actionLinkVariants({
              variant: "secondary",
              className: "gap-2 border-[#ac8546] bg-linear-to-b from-[#fffcf3] to-[#ebd6a7] text-primary shadow-[0_2px_6px_#76501b26] hover:from-[#f9eed2] hover:to-[#e7cc95]",
            })}
          >
            Ver promociones
            <ArrowRight aria-hidden="true" className="size-4" />
          </NavigationLink>
        )}
      </header>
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
