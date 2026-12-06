import { PromotionCard } from "@/components/promotions/promotion-card";
import type { StorefrontPromotion } from "@/lib/storefront-promotions";

export function PromotionList({ promotions }: { promotions: StorefrontPromotion[] }) {
  return (
    <ul className="grid items-start gap-5 md:grid-cols-2 lg:gap-6">
      {promotions.map((promotion, index) => (
        <li key={index} className="min-w-0">
          <PromotionCard promotion={promotion} />
        </li>
      ))}
    </ul>
  );
}
