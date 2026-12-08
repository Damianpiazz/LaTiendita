import { describe, expect, it } from "vitest";

import {
  isWishlistItemAvailable,
  mapWishlistItem,
  mapWishlistResponse,
  wishlistAvailabilityLabel,
  type WishlistItemDto,
} from "./wishlist";

const availableItem: WishlistItemDto = {
  productId: 7,
  name: "Auriculares inalámbricos",
  slug: "auriculares-inalambricos",
  sku: "AU-204",
  price: "129900.00",
  imageUrl: "/images/auriculares.png",
  availability: "AVAILABLE",
  addedAt: "2026-11-12T10:00:00Z",
};

describe("wishlist mapper", () => {
  it("maps the frozen DTO to the screen shape", () => {
    expect(mapWishlistItem(availableItem)).toEqual({
      productId: 7,
      name: "Auriculares inalámbricos",
      slug: "auriculares-inalambricos",
      sku: "AU-204",
      price: 129900,
      imageUrl: "/images/auriculares.png",
      availability: "AVAILABLE",
      addedAt: "12 nov 2026",
    });
  });

  it("falls back when product-service could not resolve the snapshot", () => {
    const item = mapWishlistItem({
      productId: 42,
      name: "   ",
      slug: null,
      sku: null,
      price: null,
      imageUrl: "",
      availability: "UNKNOWN",
      addedAt: "not-a-date",
    });

    expect(item).toMatchObject({
      productId: 42,
      name: "Producto #42",
      slug: null,
      sku: null,
      price: null,
      imageUrl: null,
      availability: "UNKNOWN",
      addedAt: "",
    });
  });

  it("normalizes an unexpected availability to UNKNOWN", () => {
    const item = mapWishlistItem({
      ...availableItem,
      availability: "SOMETHING_ELSE" as WishlistItemDto["availability"],
    });

    expect(item.availability).toBe("UNKNOWN");
  });

  it("keeps the backend order: newest first, then product id", () => {
    const items = mapWishlistResponse({
      items: [
        { ...availableItem, productId: 5, addedAt: "2026-10-28T10:00:00Z" },
        { ...availableItem, productId: 10, addedAt: "2026-11-12T10:00:00Z" },
        { ...availableItem, productId: 9, addedAt: "2026-11-12T10:00:00Z" },
      ],
    });

    expect(items.map((item) => item.productId)).toEqual([10, 9, 5]);
  });

  it("accepts an empty or missing response", () => {
    expect(mapWishlistResponse({ items: [] })).toEqual([]);
    expect(mapWishlistResponse(null)).toEqual([]);
  });
});

describe("wishlist availability", () => {
  it("only enables the cart for an available product", () => {
    expect(isWishlistItemAvailable("AVAILABLE")).toBe(true);
    expect(isWishlistItemAvailable("OUT_OF_STOCK")).toBe(false);
    expect(isWishlistItemAvailable("UNKNOWN")).toBe(false);
  });

  it("maps every closed enum value to its label", () => {
    expect(wishlistAvailabilityLabel("AVAILABLE")).toBe("Disponible");
    expect(wishlistAvailabilityLabel("OUT_OF_STOCK")).toBe("Sin stock");
    expect(wishlistAvailabilityLabel("UNKNOWN")).toBe("No disponible");
  });
});
