import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACCESS_TOKEN_COOKIE } from "@/lib/auth/session";
import {
  mapWishlistResponse,
  type WishlistItem,
  type WishlistResponseDto,
} from "@/lib/customers/wishlist";
import { httpClient } from "@/lib/http/client";

const WISHLIST_PATH = "/mi-cuenta/wishlist";
const WISHLIST_LOGIN_PATH = `/ingresar?next=${encodeURIComponent(WISHLIST_PATH)}`;

function statusOf(error: unknown): number | undefined {
  if (error && typeof error === "object" && "response" in error) {
    const response = (error as { response?: { status?: number } }).response;
    return typeof response?.status === "number" ? response.status : undefined;
  }

  return undefined;
}

/**
 * Reads the signed-in customer's wishlist from customer-service through the
 * gateway. The JWT stays on the server and is forwarded as a Bearer token.
 *
 * A missing session redirects to the login screen; any other failure is left to
 * the route's error boundary, which offers a retry instead of silently showing
 * an empty list (an empty list is a real, distinct state).
 */
export async function getWishlist(): Promise<WishlistItem[]> {
  const jar = await cookies();
  const token = jar.get(ACCESS_TOKEN_COOKIE)?.value;

  if (!token) {
    redirect(WISHLIST_LOGIN_PATH);
  }

  try {
    const { data } = await httpClient.get<WishlistResponseDto>(
      "/api/customers/me/wishlist",
      { headers: { Authorization: `Bearer ${token}` } },
    );

    return mapWishlistResponse(data);
  } catch (error) {
    const status = statusOf(error);

    if (status === 401 || status === 403) {
      redirect(WISHLIST_LOGIN_PATH);
    }

    throw error;
  }
}
