"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACCESS_TOKEN_COOKIE } from "@/lib/auth/session";
import { httpClient } from "@/lib/http/client";

export type WishlistActionState = {
  ok: boolean;
  message?: string;
};

const WISHLIST_PATH = "/mi-cuenta/wishlist";
const WISHLIST_LOGIN_PATH = `/ingresar?next=${encodeURIComponent(WISHLIST_PATH)}`;

function statusOf(error: unknown): number | undefined {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { status?: number } }).response;
    return typeof response?.status === "number" ? response.status : undefined;
  }

  return undefined;
}

async function authHeaders(): Promise<{ Authorization: string }> {
  const jar = await cookies();
  const token = jar.get(ACCESS_TOKEN_COOKIE)?.value;

  if (!token) {
    redirect(WISHLIST_LOGIN_PATH);
  }

  return { Authorization: `Bearer ${token}` };
}

function invalidProduct(): WishlistActionState {
  return { ok: false, message: "El producto indicado no es válido." };
}

/** Removes the product from the signed-in customer's list (idempotent `DELETE`). */
export async function removeWishlistItem(
  productId: number,
): Promise<WishlistActionState> {
  if (!Number.isInteger(productId) || productId <= 0) {
    return invalidProduct();
  }

  const headers = await authHeaders();

  try {
    await httpClient.delete(
      `/api/customers/me/wishlist/${encodeURIComponent(String(productId))}`,
      { headers },
    );
  } catch (error) {
    if (statusOf(error) === 401 || statusOf(error) === 403) {
      redirect(WISHLIST_LOGIN_PATH);
    }

    return { ok: false, message: "No pudimos quitar el producto. Intentá de nuevo." };
  }

  revalidatePath(WISHLIST_PATH);

  return { ok: true, message: "Producto quitado de tu wishlist." };
}

/**
 * Saves a product for the signed-in customer (idempotent `POST`).
 *
 * The wishlist frame has no add control yet, so this action is exercised by the
 * backend contract and tests; wiring it to product detail awaits its design.
 */
export async function addWishlistItem(
  productId: number,
): Promise<WishlistActionState> {
  if (!Number.isInteger(productId) || productId <= 0) {
    return invalidProduct();
  }

  const headers = await authHeaders();

  try {
    await httpClient.post(
      "/api/customers/me/wishlist",
      { productId },
      { headers },
    );
  } catch (error) {
    if (statusOf(error) === 401 || statusOf(error) === 403) {
      redirect(WISHLIST_LOGIN_PATH);
    }

    if (statusOf(error) === 404) {
      return { ok: false, message: "El producto ya no está disponible." };
    }

    return { ok: false, message: "No pudimos guardar el producto. Intentá de nuevo." };
  }

  revalidatePath(WISHLIST_PATH);

  return { ok: true, message: "Producto guardado en tu wishlist." };
}
