// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ removeWishlistItem: vi.fn() }));

vi.mock("@/features/customer/actions/wishlist.actions", () => ({
  removeWishlistItem: mocks.removeWishlistItem,
}));

import { useCartStore } from "@/features/cart/store/cart-store";
import type { WishlistItem } from "@/lib/customers/wishlist";

import { WishlistItemRow } from "./wishlist-item-row";

const availableItem: WishlistItem = {
  productId: 7,
  name: "Auriculares inalámbricos",
  slug: "auriculares-inalambricos",
  sku: "AU-204",
  price: 129900,
  imageUrl: null,
  availability: "AVAILABLE",
  addedAt: "12 nov 2026",
};

function renderRow(item: WishlistItem = availableItem) {
  return render(
    <ul>
      <WishlistItemRow item={item} />
    </ul>,
  );
}

describe("WishlistItemRow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCartStore.setState({ items: [] });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the product snapshot and availability of the frame", () => {
    renderRow();

    expect(screen.getByText("Auriculares inalámbricos")).toBeInTheDocument();
    expect(
      screen.getByText("SKU AU-204 · Agregado el 12 nov 2026"),
    ).toBeInTheDocument();
    expect(screen.getByText("$ 129.900")).toBeInTheDocument();
    expect(screen.getByText("Disponible")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver producto" })).toHaveAttribute(
      "href",
      "/productos/auriculares-inalambricos",
    );
  });

  it("adds an available product to the local cart", () => {
    renderRow();

    fireEvent.click(screen.getByRole("button", { name: "Agregar al carrito" }));

    expect(useCartStore.getState().items).toEqual([
      { productId: "7", quantity: 1 },
    ]);
  });

  it("never adds an out-of-stock product to the cart", () => {
    renderRow({ ...availableItem, availability: "OUT_OF_STOCK" });

    const button = screen.getByRole("button", { name: "Agregar al carrito" });

    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(useCartStore.getState().items).toEqual([]);
    expect(screen.getByText("Sin stock")).toBeInTheDocument();
  });

  it("disables the cart when availability could not be verified", () => {
    renderRow({ ...availableItem, availability: "UNKNOWN" });

    expect(screen.getByRole("button", { name: "Agregar al carrito" })).toBeDisabled();
    expect(screen.getByText("No disponible")).toBeInTheDocument();
  });

  it("removes the item through the Server Action", async () => {
    mocks.removeWishlistItem.mockResolvedValueOnce({ ok: true });

    renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Quitar" }));

    await waitFor(() => {
      expect(mocks.removeWishlistItem).toHaveBeenCalledWith(7);
    });
  });

  it("shows a recoverable message when removal fails", async () => {
    mocks.removeWishlistItem.mockResolvedValueOnce({
      ok: false,
      message: "No pudimos quitar el producto. Intentá de nuevo.",
    });

    renderRow();
    fireEvent.click(screen.getByRole("button", { name: "Quitar" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "No pudimos quitar el producto. Intentá de nuevo.",
    );
  });

  it("keeps the row usable when the product has no slug", () => {
    renderRow({ ...availableItem, slug: null });

    expect(screen.queryByRole("link", { name: "Ver producto" })).not.toBeInTheDocument();
    expect(screen.getByText("Ver producto")).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("button", { name: "Agregar al carrito" })).toBeEnabled();
  });
});
