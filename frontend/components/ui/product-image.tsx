"use client";

import { useState } from "react";

import { ImagePlaceholder } from "@/components/ui/image-placeholder";
import { resolveImageUrl } from "@/lib/images/resolve-image-url";
import { cn } from "@/lib/utils";

type ProductImageProps = {
  /**
   * Reference as the API stores it (gateway-relative path or absolute URL).
   * Missing or broken references fall back to the wireframe placeholder, so
   * one dead image never breaks the layout.
   */
  src?: string | null;
  alt: string;
  /** Classes for the real `<img>` (box size, cropping). */
  className?: string;
  /** Classes for the placeholder fallback; defaults to `className`. */
  placeholderClassName?: string;
  placeholderLabel?: string;
};

/**
 * Product image with the wireframe fallback.
 *
 * It resolves the gateway-relative URL the backend stores, and if the asset is
 * absent or fails to load it renders `ImagePlaceholder` in the exact same box.
 */
export function ProductImage({
  src,
  alt,
  className,
  placeholderClassName,
  placeholderLabel,
}: ProductImageProps) {
  const resolved = resolveImageUrl(src);
  const [brokenSrc, setBrokenSrc] = useState<string | null>(null);
  const usable = resolved !== null && resolved !== brokenSrc;

  if (!usable) {
    return (
      <ImagePlaceholder
        label={placeholderLabel}
        className={cn(placeholderClassName ?? className)}
      />
    );
  }

  return (
    // La fuente es arbitraria (storage servido por el gateway), por eso el img
    // plano en lugar de next/image, que exige configurar remotePatterns.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={resolved}
      alt={alt}
      loading="lazy"
      onError={() => setBrokenSrc(resolved)}
      className={className}
    />
  );
}
