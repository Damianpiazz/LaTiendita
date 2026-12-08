import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
  cookieGet: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    mocks.redirect(path);
    throw new Error("NEXT_REDIRECT");
  },
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: mocks.cookieGet }) }));

import { httpClient } from "@/lib/http/client";

import { addWishlistItem, removeWishlistItem } from "./wishlist.actions";

const authHeaders = { Authorization: "Bearer customer-token" };

describe("wishlist actions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cookieGet.mockReturnValue({ value: "customer-token" });
  });

  it("removes the product with the session JWT and revalidates the page", async () => {
    const remove = vi.spyOn(httpClient, "delete").mockResolvedValueOnce({} as never);

    const state = await removeWishlistItem(7);

    expect(remove).toHaveBeenCalledWith("/api/customers/me/wishlist/7", {
      headers: authHeaders,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/mi-cuenta/wishlist");
    expect(state).toEqual({ ok: true, message: "Producto quitado de tu wishlist." });
  });

  it("does not call the API for an invalid product id", async () => {
    const remove = vi.spyOn(httpClient, "delete");

    const state = await removeWishlistItem(0);

    expect(remove).not.toHaveBeenCalled();
    expect(state).toEqual({
      ok: false,
      message: "El producto indicado no es válido.",
    });
  });

  it("returns a recoverable error when removal fails", async () => {
    vi.spyOn(httpClient, "delete").mockRejectedValueOnce({ response: { status: 500 } });

    const state = await removeWishlistItem(7);

    expect(state).toEqual({
      ok: false,
      message: "No pudimos quitar el producto. Intentá de nuevo.",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("redirects to login when removal is unauthorized", async () => {
    vi.spyOn(httpClient, "delete").mockRejectedValueOnce({ response: { status: 401 } });

    await expect(removeWishlistItem(7)).rejects.toThrow("NEXT_REDIRECT");

    expect(mocks.redirect).toHaveBeenCalledWith(
      "/ingresar?next=%2Fmi-cuenta%2Fwishlist",
    );
  });

  it("adds the product with the frozen request body and revalidates", async () => {
    const post = vi.spyOn(httpClient, "post").mockResolvedValueOnce({} as never);

    const state = await addWishlistItem(7);

    expect(post).toHaveBeenCalledWith(
      "/api/customers/me/wishlist",
      { productId: 7 },
      { headers: authHeaders },
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/mi-cuenta/wishlist");
    expect(state).toEqual({ ok: true, message: "Producto guardado en tu wishlist." });
  });

  it("explains a product that product-service no longer knows", async () => {
    vi.spyOn(httpClient, "post").mockRejectedValueOnce({ response: { status: 404 } });

    const state = await addWishlistItem(999);

    expect(state).toEqual({
      ok: false,
      message: "El producto ya no está disponible.",
    });
  });
});
