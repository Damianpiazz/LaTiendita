"use client";

import Link from "next/link";
import { useState, useTransition } from "react";

import { ProductImage } from "@/components/ui/product-image";
import { removeWishlistItem } from "@/features/customer/actions/wishlist.actions";
import { WishlistStatusBadge } from "@/features/customer/components/wishlist-status-badge";
import { useCartStore } from "@/features/cart/store/cart-store";
import { formatPrice } from "@/features/product/helpers/format-price";
import {
  isWishlistItemAvailable,
  type WishlistItem,
} from "@/lib/customers/wishlist";

function metaLine(item: WishlistItem): string {
  const parts = [
    item.sku ? `SKU ${item.sku}` : null,
    item.addedAt ? `Agregado el ${item.addedAt}` : null,
  ].filter(Boolean);

  return parts.length > 0 ? parts.join(" · ") : "Guardado en tu wishlist";
}

/**
 * One 80px row of `Productos guardados`.
 *
 * The columns mirror the frame (64px thumb, 413px copy, 100px price, 90px
 * status, 277px actions). `Agregar al carrito` is only enabled for a resolved,
 * in-stock product; `Sin stock` and `No disponible` keep the row visible and
 * removable but never add to the cart.
 */
export function WishlistItemRow({ item }: { item: WishlistItem }) {
  const addItem = useCartStore((state) => state.addItem);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const available = isWishlistItemAvailable(item.availability);

  function handleRemove() {
    setError(null);
    startTransition(async () => {
      const result = await removeWishlistItem(item.productId);

      if (!result.ok) {
        setError(result.message ?? "No pudimos quitar el producto.");
      }
    });
  }

  function handleAddToCart() {
    addItem(String(item.productId));
    setAnnouncement(`Agregado al carrito: ${item.name}.`);
  }

  return (
    <li className="grid min-h-20 grid-cols-[minmax(0,1fr)_100px_90px_277px] items-center gap-4 border border-wf-line px-4 py-2">
      <div className="flex min-w-0 items-center gap-4">
        <ProductImage
          src={item.imageUrl}
          alt={item.name}
          className="size-16 shrink-0 rounded-wf-sm object-cover"
          placeholderClassName="size-16 shrink-0"
          placeholderLabel="Imagen"
        />

        <div className="flex min-w-0 flex-col gap-1">
          <span
            className="truncate text-sm leading-[17px] font-medium text-wf-ink"
            title={item.name}
          >
            {item.name}
          </span>
          <span className="truncate text-xs leading-[15px] text-wf-ink-muted">
            {metaLine(item)}
          </span>
          <button
            type="button"
            onClick={handleRemove}
            disabled={pending}
            aria-busy={pending}
            className="self-start text-xs leading-[15px] text-wf-ink-muted underline-offset-2 transition-colors hover:text-wf-ink hover:underline disabled:opacity-50"
          >
            Quitar
          </button>
          {error ? (
            <span role="alert" className="text-xs leading-[15px] text-wf-ink-secondary">
              {error}
            </span>
          ) : null}
        </div>
      </div>

      <span className="text-sm leading-[17px] font-medium text-wf-ink">
        {item.price === null ? "—" : formatPrice(item.price)}
      </span>

      <WishlistStatusBadge availability={item.availability} />

      <div className="flex items-center gap-2">
        {item.slug ? (
          <Link
            href={`/productos/${item.slug}`}
            className="inline-flex h-10 w-[120px] items-center justify-center rounded-wf-sm border border-wf-line-strong bg-wf-surface px-4 text-sm font-medium text-wf-ink-secondary transition-colors hover:bg-wf-canvas"
          >
            Ver producto
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="inline-flex h-10 w-[120px] items-center justify-center rounded-wf-sm border border-wf-line-strong bg-wf-surface px-4 text-sm font-medium text-wf-ink-secondary opacity-50"
          >
            Ver producto
          </span>
        )}

        <button
          type="button"
          onClick={handleAddToCart}
          disabled={!available}
          aria-disabled={!available}
          title={
            available
              ? undefined
              : item.availability === "OUT_OF_STOCK"
                ? "Este producto no tiene stock."
                : "No pudimos verificar la disponibilidad de este producto."
          }
          className="inline-flex h-10 w-[149px] items-center justify-center rounded-wf-sm bg-wf-inverse px-4 text-sm font-medium text-wf-on-inverse transition-colors hover:bg-wf-ink disabled:pointer-events-none disabled:opacity-50"
        >
          Agregar al carrito
        </button>

        <span aria-live="polite" className="sr-only">
          {announcement}
        </span>
      </div>
    </li>
  );
}
