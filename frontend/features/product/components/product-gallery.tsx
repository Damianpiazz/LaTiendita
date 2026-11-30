"use client";

import { useState } from "react";

import { ProductImage } from "@/components/ui/product-image";
import { cn } from "@/lib/utils";

type ProductGalleryProps = {
  /** Number of images the product has; the wireframe seeds four. */
  count: number;
  /** Image references in order; entries missing fall back to placeholders. */
  images?: string[];
  /** Alt text of the main image, normally the product name. */
  alt?: string;
};

/**
 * Main image plus thumbnails of the detail screen.
 *
 * Each slot renders the real image when the catalog provides one and the
 * wireframe placeholder when it does not, so the layout stays identical while
 * the seed images load from the blob storage.
 */
export function ProductGallery({ count, images = [], alt = "Imagen del producto" }: ProductGalleryProps) {
  const [selected, setSelected] = useState(0);
  const slots = Math.max(count, images.length, 1);
  const main = images[selected];

  return (
    <div className="flex w-full min-w-0 flex-col gap-3.5">
      <ProductImage
        src={main}
        alt={alt}
        className="aspect-[4/3] w-full rounded-wf-md object-cover"
        placeholderClassName="aspect-[4/3] w-full rounded-wf-md border border-wf-line-strong text-[13px]"
        placeholderLabel="[ Imagen principal — 640 x 480 ]"
      />

      <ul className="flex flex-wrap gap-3">
        {Array.from({ length: slots }, (_, index) => (
          <li key={index}>
            <button
              type="button"
              aria-label={`Imagen ${index + 1} de ${slots}`}
              aria-pressed={selected === index}
              onClick={() => setSelected(index)}
              className={cn(
                "flex size-[88px] items-center justify-center overflow-hidden bg-wf-subtle text-[11px] text-wf-ink-subtle",
                selected === index
                  ? "border-2 border-wf-inverse"
                  : "border border-wf-muted",
              )}
            >
              <ProductImage
                src={images[index]}
                alt=""
                className="size-full object-cover"
                placeholderClassName="size-full rounded-none bg-wf-subtle text-[11px]"
                placeholderLabel="[ img ]"
              />
            </button>
          </li>
        ))}
      </ul>

      <span className="text-xs text-wf-ink-subtle">
        {selected + 1} de {slots} — hacé clic para cambiar la imagen
      </span>
    </div>
  );
}
