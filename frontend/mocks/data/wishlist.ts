import { MockHttpError } from "@/mocks/adapter";
import type {
  WishlistItemDto,
  WishlistResponseDto,
} from "@/lib/customers/wishlist";

/**
 * In-memory wishlist fixture for `NEXT_PUBLIC_USE_MOCKS=true`.
 *
 * Product ids are numeric and do not join against `data/products.ts` (whose ids
 * are slugs): this mirrors the real contract, where the wishlist stores a
 * `productId` and customer-service resolves the snapshot against product-service.
 */
const productCatalog: Record<number, Omit<WishlistItemDto, "addedAt">> = {
  7: {
    productId: 7,
    name: "Auriculares inalámbricos",
    slug: "auriculares-inalambricos",
    sku: "AU-204",
    price: "129900.00",
    imageUrl: null,
    availability: "AVAILABLE",
  },
  5: {
    productId: 5,
    name: "Teclado mecánico",
    slug: "teclado-mecanico",
    sku: "TE-118",
    price: "89900.00",
    imageUrl: null,
    availability: "AVAILABLE",
  },
  10: {
    productId: 10,
    name: "Mouse ergonómico",
    slug: "mouse-ergonomico",
    sku: "MO-072",
    price: "54900.00",
    imageUrl: null,
    availability: "OUT_OF_STOCK",
  },
};

const seedLists: Record<string, WishlistItemDto[]> = {
  "mock-user-1": [
    { ...productCatalog[7], addedAt: "2026-11-12T10:00:00Z" },
    { ...productCatalog[5], addedAt: "2026-10-28T10:00:00Z" },
    { ...productCatalog[10], addedAt: "2026-10-03T10:00:00Z" },
  ],
};

function cloneSeed(): Record<string, WishlistItemDto[]> {
  return Object.fromEntries(
    Object.entries(seedLists).map(([userId, items]) => [
      userId,
      items.map((item) => ({ ...item })),
    ]),
  );
}

let lists: Record<string, WishlistItemDto[]> = cloneSeed();

function listOf(userId: string): WishlistItemDto[] {
  lists[userId] ??= [];

  return lists[userId];
}

function sortItems(items: WishlistItemDto[]): WishlistItemDto[] {
  return items
    .slice()
    .sort(
      (a, b) =>
        Date.parse(b.addedAt) - Date.parse(a.addedAt) || b.productId - a.productId,
    );
}

/** Test helper: restores every user to the seeded list. */
export function resetWishlistMock(): void {
  lists = cloneSeed();
}

export function listWishlistMock(userId: string): WishlistResponseDto {
  return { items: sortItems(listOf(userId)) };
}

export function addWishlistMock(
  userId: string,
  productId: number,
): WishlistItemDto {
  const items = listOf(userId);
  const existing = items.find((item) => item.productId === productId);

  if (existing) {
    return existing;
  }

  const product = productCatalog[productId];

  if (!product) {
    throw new MockHttpError(404, { title: "Product not found" });
  }

  const item: WishlistItemDto = {
    ...product,
    addedAt: new Date().toISOString(),
  };

  items.push(item);

  return item;
}

export function removeWishlistMock(userId: string, productId: number): null {
  lists[userId] = listOf(userId).filter((item) => item.productId !== productId);

  return null;
}
