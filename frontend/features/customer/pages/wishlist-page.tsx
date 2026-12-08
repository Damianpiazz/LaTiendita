import { Suspense } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";
import {
  WishlistPanel,
  WishlistSkeleton,
} from "@/features/customer/components/wishlist-panel";
import { getWishlist } from "@/features/customer/services/wishlist.service";

/**
 * `/mi-cuenta/wishlist`: reads the signed-in customer's list on the server and
 * renders it inside the shared account shell. Mutations are Server Actions in
 * `wishlist.actions.ts`.
 */
export function WishlistPage() {
  return (
    <AccountPageShell
      title="Wishlist"
      description="Guardá productos, recibí alertas de precio y compartí listas."
      breadcrumbCurrent="Wishlist"
    >
      <Suspense fallback={<WishlistSkeleton />}>
        <WishlistContent />
      </Suspense>
    </AccountPageShell>
  );
}

async function WishlistContent() {
  const items = await getWishlist();

  return <WishlistPanel items={items} />;
}
