import Link from "next/link";

import { WishlistItemRow } from "@/features/customer/components/wishlist-item-row";
import type { WishlistItem } from "@/lib/customers/wishlist";

const COLUMNS = "grid-cols-[minmax(0,1fr)_100px_90px_277px]";

/**
 * `Productos guardados` card of the wishlist frame: 1080px white surface, 20px
 * padding, 16px between title, 32px head and the outlined 80px rows.
 */
export function WishlistPanel({ items }: { items: WishlistItem[] }) {
  return (
    <section className="rounded-wf-md border border-wf-line bg-wf-surface p-5">
      <h2 className="text-base leading-[19px] font-bold text-wf-ink">
        Productos guardados
      </h2>

      {items.length === 0 ? (
        <div className="mt-4 flex flex-col items-center gap-3 rounded-wf-sm border border-dashed border-wf-line-strong px-6 py-10 text-center">
          <p className="text-sm text-wf-ink-muted">
            Todavía no guardaste productos en tu wishlist.
          </p>
          <Link
            href="/productos"
            className="text-sm font-medium text-wf-ink underline-offset-2 hover:underline"
          >
            Explorar productos
          </Link>
        </div>
      ) : (
        <div className="mt-4 flex flex-col gap-4">
          <div
            className={`grid h-8 ${COLUMNS} items-center gap-4 px-4 text-xs leading-[15px] text-wf-ink-muted`}
          >
            <span>Producto</span>
            <span>Precio</span>
            <span>Disponibilidad</span>
            <span>Acciones</span>
          </div>

          <ul className="flex flex-col gap-4">
            {items.map((item) => (
              <WishlistItemRow key={item.productId} item={item} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Loading state of the route's Suspense boundary, shaped like the final card. */
export function WishlistSkeleton() {
  return (
    <section
      aria-busy="true"
      className="animate-pulse rounded-wf-md border border-wf-line bg-wf-surface p-5"
    >
      <div className="h-[19px] w-40 rounded-wf-xs bg-wf-subtle" />

      <div className="mt-4 flex flex-col gap-4">
        <div className="h-8 rounded-wf-xs bg-wf-canvas" />

        {[0, 1, 2].map((row) => (
          <div key={row} className="h-20 rounded-wf-sm bg-wf-canvas" />
        ))}
      </div>
    </section>
  );
}
