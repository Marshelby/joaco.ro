"use client";

import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";

export default function ErrorPromociones({ unstable_retry }: { unstable_retry: () => void }) {
  return (
    <div className="space-y-6">
      <PageHeader title="Promociones" />
      <div className="space-y-3 rounded-xl border border-border bg-card p-4">
        <p role="alert" className="text-sm text-destructive">No se pudieron cargar las promociones. Intenta nuevamente.</p>
        <Button type="button" variant="outline" onClick={unstable_retry}>Reintentar</Button>
      </div>
    </div>
  );
}
