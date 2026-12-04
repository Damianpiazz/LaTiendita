"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { CartEmpty } from "@/features/cart/components/cart-empty";
import { buildCartLines, countUnits, sumSubtotal } from "@/features/cart/helpers/cart-totals";
import { useCartStore } from "@/features/cart/store/cart-store";
import type { Product } from "@/features/product/types";

import { OrderSummary } from "./order-summary";

type CheckoutResponse = {
  checkoutUrl?: string;
  error?: string;
};

type PaymentViewProps = {
  products: Product[];
};

/**
 * Payment step: asks the BFF to create the order and the Mercado Pago
 * preference, then sends the browser to the hosted checkout.
 */
export function PaymentView({ products }: PaymentViewProps) {
  const router = useRouter();
  const items = useCartStore((state) => state.items);
  const lines = buildCartLines(items, products);
  const units = countUnits(lines);
  const subtotal = sumSubtotal(lines);
  const [isPending, setIsPending] = useState(false);
  const [error, setError] = useState("");

  if (lines.length === 0) {
    return <CartEmpty />;
  }

  async function handlePay() {
    setIsPending(true);
    setError("");

    try {
      const response = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: lines.map((line) => ({
            productId: line.product.id,
            quantity: line.quantity,
          })),
        }),
      });
      const data = (await response.json()) as CheckoutResponse;

      if (response.status === 401) {
        router.push("/ingresar?next=/checkout/pago");
        return;
      }

      if (!response.ok || !data.checkoutUrl) {
        throw new Error(data.error || "No pudimos iniciar el pago. Intentá de nuevo.");
      }

      window.location.assign(data.checkoutUrl);
    } catch (payError) {
      setError(
        payError instanceof Error && payError.message
          ? payError.message
          : "No pudimos iniciar el pago. Intentá de nuevo.",
      );
      setIsPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-6 lg:flex-row">
      <div className="flex min-w-0 flex-1 flex-col gap-6">
        <div className="flex flex-col gap-3 rounded-wf-md border border-wf-line bg-wf-surface p-5">
          <h2 className="text-base font-bold text-wf-ink">Pago seguro</h2>
          <p className="text-sm text-wf-ink-secondary">
            Al continuar se crea tu pedido y te derivamos al checkout de Mercado
            Pago para elegir el medio de pago.
          </p>
          {error ? (
            <p role="alert" className="text-sm text-red-600">
              {error}
            </p>
          ) : null}
        </div>
      </div>

      <OrderSummary
        units={units}
        subtotal={subtotal}
        total={subtotal}
        primaryAction={{
          label: isPending ? "Generando pago..." : "Pagar con Mercado Pago",
          type: "button",
          disabled: isPending,
          onClick: handlePay,
        }}
        secondaryAction={{ label: "Volver al envío", href: "/checkout/envio" }}
      />
    </div>
  );
}
