import { Suspense } from "react";

import { EmptyState } from "@/components/feedback/empty-state";
import { ErrorState } from "@/components/feedback/error-state";
import { Container } from "@/components/layout/container";
import styles from "@/components/promotions/promotion-heading.module.css";
import { PromotionList } from "@/components/promotions/promotion-list";
import { PromotionLoading } from "@/components/promotions/promotion-loading";
import { ROUTES } from "@/config/routes";
import { getStorefrontPromotions } from "@/lib/storefront-promotions";

export const metadata = {
  title: "Promociones",
  alternates: { canonical: ROUTES.promotions },
};

export default function PromotionsPage() {
  return (
    <Container className="space-y-6 py-6 sm:space-y-8 sm:py-10">
      <header className={styles.heading}>
        <h1 className="text-3xl font-semibold tracking-tight text-primary wrap-anywhere sm:text-4xl">Promociones</h1>
      </header>
      <Suspense fallback={<PromotionLoading />}>
        <PromotionsContent />
      </Suspense>
    </Container>
  );
}

async function PromotionsContent() {
  const promotions = await getStorefrontPromotions();

  if (promotions === null) {
    return <ErrorState title="No pudimos cargar las promociones" description="Inténtalo nuevamente en unos momentos." />;
  }
  if (!promotions.length) {
    return <EmptyState title="Por ahora no hay promociones disponibles" description="Vuelve a consultar para conocer nuestras próximas ofertas." />;
  }
  return <PromotionList promotions={promotions} />;
}
