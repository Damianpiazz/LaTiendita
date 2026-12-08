import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  get: vi.fn(),
  cookieGet: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("@/lib/http/client", () => ({ httpClient: { get: mocks.get } }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.cookieGet }) }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    mocks.redirect(path);
    throw new Error("NEXT_REDIRECT");
  },
}));

import { getWishlist } from "./wishlist.service";

const wishlistDto = {
  items: [
    {
      productId: 7,
      name: "Auriculares inalámbricos",
      slug: "auriculares-inalambricos",
      sku: "AU-204",
      price: "129900.00",
      imageUrl: null,
      availability: "AVAILABLE",
      addedAt: "2026-11-12T10:00:00Z",
    },
  ],
};

describe("getWishlist", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to login when there is no session", async () => {
    mocks.cookieGet.mockReturnValue(undefined);

    await expect(getWishlist()).rejects.toThrow("NEXT_REDIRECT");

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/ingresar?next=%2Fmi-cuenta%2Fwishlist",
    );
    expect(mocks.get).not.toHaveBeenCalled();
  });

  it("reads the wishlist with the session JWT and maps it", async () => {
    mocks.cookieGet.mockReturnValue({ value: "jwt-real" });
    mocks.get.mockResolvedValue({ data: wishlistDto });

    const items = await getWishlist();

    expect(mocks.get).toHaveBeenCalledWith("/api/customers/me/wishlist", {
      headers: { Authorization: "Bearer jwt-real" },
    });
    expect(items).toEqual([
      expect.objectContaining({
        productId: 7,
        name: "Auriculares inalámbricos",
        price: 129900,
        availability: "AVAILABLE",
        addedAt: "12 nov 2026",
      }),
    ]);
  });

  it("redirects when the gateway rejects the token", async () => {
    mocks.cookieGet.mockReturnValue({ value: "expired" });
    mocks.get.mockRejectedValue({ response: { status: 401 } });

    await expect(getWishlist()).rejects.toThrow("NEXT_REDIRECT");

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/ingresar?next=%2Fmi-cuenta%2Fwishlist",
    );
  });

  it("rethrows a server failure so the route shows its error state", async () => {
    mocks.cookieGet.mockReturnValue({ value: "jwt-real" });
    mocks.get.mockRejectedValue({ response: { status: 503 } });

    await expect(getWishlist()).rejects.toEqual({ response: { status: 503 } });
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
});
