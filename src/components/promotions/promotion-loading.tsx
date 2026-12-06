import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export function PromotionLoading({ featured = false }: { featured?: boolean }) {
  return (
    <div role="status" aria-label="Cargando promociones" className={cn("grid gap-5", !featured && "md:grid-cols-2")}>
      {Array.from({ length: featured ? 1 : 2 }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className={cn(
            "grid overflow-hidden rounded-2xl border border-border bg-card shadow-sm",
            featured && "md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]",
          )}
        >
          <Skeleton className={cn("h-52 rounded-none sm:h-64", featured && "md:h-full md:min-h-80")} />
          <div className="space-y-4 p-4 sm:p-6">
            <Skeleton className="h-8 w-2/3" />
            <Skeleton className="h-5 w-4/5" />
            <Skeleton className="h-20 rounded-xl" />
            <Skeleton className="h-11 rounded-xl" />
            <Skeleton className="h-12 rounded-xl" />
          </div>
        </div>
      ))}
    </div>
  );
}
