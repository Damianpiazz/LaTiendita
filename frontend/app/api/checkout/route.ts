import { AxiosError } from "axios";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";

import { getProducts } from "@/features/product/services/catalog.service";
import {
  ACCESS_TOKEN_COOKIE,
  decodeUserCookie,
  USER_COOKIE,
} from "@/lib/auth/session";
import { httpClient } from "@/lib/http/client";

type CheckoutItem = { productId: string; quantity: number };

type OrderResponse = {
  id: number;
  orderNumber: string;
  total: number | string;
};

type PaymentResponse = {
  id: number;
  preferenceId?: string | null;
  checkoutUrl?: string | null;
};

const FALLBACK_ERROR = "No pudimos iniciar el pago. Intentá de nuevo.";

function parseItems(payload: unknown): CheckoutItem[] | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const raw = (payload as Record<string, unknown>).items;
  if (!Array.isArray(raw) || raw.length === 0) {
    return null;
  }

  const items: CheckoutItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") {
      return null;
    }
    const record = entry as Record<string, unknown>;
    const productId = String(record.productId ?? "").trim();
    const quantity = Number(record.quantity);

    if (!/^\d+$/.test(productId) || !Number.isInteger(quantity) || quantity < 1) {
      return null;
    }
    items.push({ productId, quantity });
  }

  return items;
}

function errorMessage(error: unknown): string {
  if (error instanceof AxiosError) {
    const data = error.response?.data as
      | { detail?: unknown; message?: unknown }
      | undefined;
    const detail = typeof data?.detail === "string" ? data.detail : "";
    const message = typeof data?.message === "string" ? data.message : "";
    return detail.trim() || message.trim() || FALLBACK_ERROR;
  }

  return error instanceof Error && error.message ? error.message : FALLBACK_ERROR;
}

/**
 * Same-origin BFF for the payment step.
 *
 * The browser only sends cart lines: the catalog prices, the session token and
 * the payer email are resolved here, so the order total is calculated from the
 * same prices the order-service will use to validate it.
 */
export async function POST(request: Request) {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return NextResponse.json({ error: "Solicitud inválida." }, { status: 400 });
  }

  const items = parseItems(payload);
  if (!items) {
    return NextResponse.json(
      { error: "El carrito no tiene productos válidos." },
      { status: 400 },
    );
  }

  const jar = await cookies();
  const token = jar.get(ACCESS_TOKEN_COOKIE)?.value;
  const user = token ? decodeUserCookie(jar.get(USER_COOKIE)?.value) : null;

  if (!token || !user) {
    return NextResponse.json(
      { error: "Ingresá a tu cuenta para continuar con el pago." },
      { status: 401 },
    );
  }

  const products = await getProducts();
  const productsById = new Map(products.map((product) => [product.id, product]));
  const lines = items.flatMap((item) => {
    const product = productsById.get(item.productId);
    return product ? [{ product, quantity: item.quantity }] : [];
  });

  if (lines.length === 0) {
    return NextResponse.json(
      { error: "Los productos del carrito ya no están disponibles." },
      { status: 400 },
    );
  }

  const total = Math.round(
    lines.reduce((sum, line) => sum + line.product.price * line.quantity, 0) * 100,
  ) / 100;
  const headers = { Authorization: `Bearer ${token}` };

  try {
    const { data: order } = await httpClient.post<OrderResponse>(
      "/api/orders",
      {
        items: lines.map((line) => ({
          productId: Number(line.product.id),
          quantity: line.quantity,
        })),
        total,
      },
      { headers },
    );

    const origin = new URL(request.url).origin;
    const confirmationUrl = `${origin}/checkout/confirmacion`;

    const { data: payment } = await httpClient.post<PaymentResponse>(
      "/api/payments",
      {
        orderId: order.id,
        payerEmail: user.email,
        backUrlSuccess: confirmationUrl,
        backUrlFailure: confirmationUrl,
        backUrlPending: confirmationUrl,
      },
      { headers },
    );

    if (!payment.checkoutUrl) {
      return NextResponse.json(
        { error: "El proveedor de pago no devolvió un link de checkout." },
        { status: 502 },
      );
    }

    return NextResponse.json({
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: payment.id,
      preferenceId: payment.preferenceId ?? null,
      checkoutUrl: payment.checkoutUrl,
      total,
    });
  } catch (error) {
    const status = error instanceof AxiosError ? error.response?.status : undefined;
    return NextResponse.json(
      { error: errorMessage(error) },
      { status: status === 401 || status === 403 ? 401 : 502 },
    );
  }
}
