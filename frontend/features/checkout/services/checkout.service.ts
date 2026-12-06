import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { ACCESS_TOKEN_COOKIE } from "@/lib/auth/session";
import { httpClient } from "@/lib/http/client";

export type CheckoutPaymentLookup = {
  id: number;
  orderId: number;
  status: string;
  externalReference?: string | null;
};

type OrderLookup = {
  id: number | string;
  orderNumber?: string | null;
};

type Page<T> = { content?: T[] };

async function authToken(nextPath: string): Promise<string> {
  const jar = await cookies();
  const token = jar.get(ACCESS_TOKEN_COOKIE)?.value;
  if (!token) {
    redirect(`/ingresar?next=${encodeURIComponent(nextPath)}`);
  }
  return token;
}

export async function getPaymentByExternalReference(
  externalReference: string,
): Promise<CheckoutPaymentLookup | null> {
  const nextPath = `/checkout/confirmacion?external_reference=${encodeURIComponent(externalReference)}`;
  const token = await authToken(nextPath);

  try {
    const { data } = await httpClient.get<CheckoutPaymentLookup>(
      `/api/payments/reference/${encodeURIComponent(externalReference)}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    return data;
  } catch (error) {
    const status =
      error && typeof error === "object" && "response" in error
        ? (error as { response?: { status?: number } }).response?.status
        : undefined;
    if (status === 401 || status === 403) {
      redirect(`/ingresar?next=${encodeURIComponent(nextPath)}`);
    }
    if (status === 404) return null;
    return null;
  }
}

export async function findOrderIdByOrderNumber(orderNumber: string): Promise<number | null> {
  const nextPath = `/checkout/confirmacion?external_reference=${encodeURIComponent(orderNumber)}`;
  const token = await authToken(nextPath);

  try {
    const { data } = await httpClient.get<Page<OrderLookup> | OrderLookup[]>("/api/orders", {
      params: { page: 0, size: 20, sort: "createdAt,desc" },
      headers: { Authorization: `Bearer ${token}` },
    });
    const items = Array.isArray(data) ? data : (data.content ?? []);
    const match = items.find((order) => order.orderNumber === orderNumber);
    return match ? Number(match.id) : null;
  } catch {
    return null;
  }
}
