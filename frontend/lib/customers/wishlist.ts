import { displayDate } from "@/lib/customers/profile";

/** Closed enum shared with `customer-service` (ODD S2). */
export type WishlistAvailability = "AVAILABLE" | "OUT_OF_STOCK" | "UNKNOWN";

/** `WishlistItemDto` returned by `GET/POST /api/customers/me/wishlist`. */
export type WishlistItemDto = {
  productId: number;
  name: string;
  slug?: string | null;
  sku?: string | null;
  price?: number | string | null;
  imageUrl?: string | null;
  availability: WishlistAvailability;
  /** ISO-8601 instant, e.g. `2026-11-12T10:00:00Z`. */
  addedAt: string;
};

/** `WishlistResponse` wraps the list so it can grow without breaking clients. */
export type WishlistResponseDto = {
  items: WishlistItemDto[];
};

/** Shape the `/mi-cuenta/wishlist` screen renders. */
export type WishlistItem = {
  productId: number;
  name: string;
  slug: string | null;
  sku: string | null;
  price: number | null;
  imageUrl: string | null;
  availability: WishlistAvailability;
  /** Display date, e.g. `12 nov 2026`; empty when the backend has no valid date. */
  addedAt: string;
};

const AVAILABILITY_LABELS: Record<WishlistAvailability, string> = {
  AVAILABLE: "Disponible",
  OUT_OF_STOCK: "Sin stock",
  UNKNOWN: "No disponible",
};

const AVAILABILITIES = new Set<WishlistAvailability>([
  "AVAILABLE",
  "OUT_OF_STOCK",
  "UNKNOWN",
]);

function timestamp(value: string | null | undefined): number {
  const time = Date.parse(value ?? "");
  return Number.isNaN(time) ? 0 : time;
}

function toAvailability(value: string | null | undefined): WishlistAvailability {
  const normalized = value?.trim().toUpperCase() as WishlistAvailability | undefined;

  return normalized && AVAILABILITIES.has(normalized) ? normalized : "UNKNOWN";
}

function toPrice(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const price = Number(value);

  return Number.isFinite(price) && price >= 0 ? price : null;
}

export function wishlistAvailabilityLabel(availability: WishlistAvailability): string {
  return AVAILABILITY_LABELS[availability];
}

/** The cart action is enabled only for a resolved, in-stock product (ODD S4/S5). */
export function isWishlistItemAvailable(availability: WishlistAvailability): boolean {
  return availability === "AVAILABLE";
}

export function mapWishlistItem(dto: WishlistItemDto): WishlistItem {
  const name = dto.name?.trim() || `Producto #${dto.productId}`;

  return {
    productId: dto.productId,
    name,
    slug: dto.slug?.trim() || null,
    sku: dto.sku?.trim() || null,
    price: toPrice(dto.price),
    imageUrl: dto.imageUrl?.trim() || null,
    availability: toAvailability(dto.availability),
    addedAt: displayDate(dto.addedAt) ?? "",
  };
}

/**
 * Maps the frozen contract to the screen shape, keeping the backend order
 * (`created_at DESC, product_id DESC`). Sorting here also keeps the mock adapter
 * honest if a future fixture is appended out of order.
 */
export function mapWishlistResponse(dto: WishlistResponseDto | null | undefined): WishlistItem[] {
  const items = dto?.items ?? [];

  return items
    .slice()
    .sort(
      (a, b) =>
        timestamp(b.addedAt) - timestamp(a.addedAt) || b.productId - a.productId,
    )
    .map(mapWishlistItem);
}
