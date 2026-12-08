import {
  wishlistAvailabilityLabel,
  type WishlistAvailability,
} from "@/lib/customers/wishlist";
import { cn } from "@/lib/utils";

/**
 * 24px pill of the wishlist rows. The frame draws `Disponible` and `Sin stock`
 * with the same neutral `background/subtle`; `UNKNOWN` only appears when
 * product-service could not be reached, so it keeps the neutral palette with a
 * hairline to signal the unverified state.
 */
const statusStyles: Record<WishlistAvailability, string> = {
  AVAILABLE: "bg-wf-subtle text-wf-ink-secondary",
  OUT_OF_STOCK: "bg-wf-subtle text-wf-ink-secondary",
  UNKNOWN: "border border-wf-line-strong text-wf-ink-muted",
};

export function WishlistStatusBadge({
  availability,
}: {
  availability: WishlistAvailability;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-6 w-[90px] items-center justify-center rounded-full px-2 text-xs",
        statusStyles[availability],
      )}
    >
      {wishlistAvailabilityLabel(availability)}
    </span>
  );
}
