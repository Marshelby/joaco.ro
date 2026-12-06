"use client";

import { Leaf } from "lucide-react";
import Image from "next/image";
import { useState } from "react";

export function PromotionPhoto({ src, sizes }: { src: string | null; sizes: string }) {
  const [failedSource, setFailedSource] = useState<string | null>(null);

  if (!src || src === failedSource) {
    return (
      <div aria-hidden="true" className="grid size-full place-items-center bg-primary/8 text-primary">
        <Leaf className="size-1/3 max-h-12 max-w-12 stroke-[1.4]" />
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt=""
      fill
      sizes={sizes}
      className="object-contain"
      onError={() => setFailedSource(src)}
    />
  );
}
