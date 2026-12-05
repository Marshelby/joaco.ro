import { PageHeader } from "@/components/shared/page-header";

export default function CargandoPromociones() {
  return (
    <div className="space-y-6">
      <PageHeader title="Promociones" />
      <p role="status" className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
        Cargando promociones…
      </p>
    </div>
  );
}
