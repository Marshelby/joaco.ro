"use client";

import { useState, type ReactNode } from "react";

export function PromotionCover({ id, fallback, historica = false }: { id: string; fallback: ReactNode; historica?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;

  return (
    <div className="flex min-w-0 items-center bg-white">
      {/* eslint-disable-next-line @next/next/no-img-element -- El archivo ya se entrega en WebP a 16:9. */}
      <img src={`/api/promociones/${historica ? "portada-pedido" : "portada"}?id=${encodeURIComponent(id)}`} alt=""
        width={1600} height={900} loading="lazy" className="h-auto w-full object-contain"
        onError={() => setFailed(true)} />
    </div>
  );
}
