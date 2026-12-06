"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { useCartStore } from "@/features/cart/store/cart-store";

type Props = {
  status: "approved" | "pending" | "failure" | "unknown";
  orderId?: number;
  orderReference?: string;
};

export function CheckoutConfirmationClient({ status, orderId, orderReference }: Props) {
  const router = useRouter();
  const clear = useCartStore((state) => state.clear);

  useEffect(() => {
    if (status === "approved") {
      clear();
      if (orderId) {
        router.replace(`/mi-cuenta/pedidos/${orderId}`);
      }
    }
  }, [status, orderId, clear, router]);

  if (status === "approved" && orderId) {
    return (
      <div className="rounded-wf-md border border-wf-line bg-wf-surface p-6">
        <p className="text-sm text-wf-ink-muted">Pago confirmado. Redirigiendo al resumen del pedido...</p>
      </div>
    );
  }

  const title =
    status === "approved"
      ? "Pago confirmado"
      : status === "pending"
        ? "Pago pendiente"
        : status === "failure"
          ? "No se pudo completar el pago"
          : "Estado de pago";

  const message =
    status === "approved"
      ? "Tu pago fue confirmado."
      : status === "pending"
        ? "Tu pago quedó pendiente. Cuando se acredite vas a poder ver el resumen del pedido."
        : status === "failure"
          ? "El pago no se completó. Podés volver al checkout e intentarlo nuevamente."
          : "No pudimos confirmar el estado del pago con la información recibida.";

  return (
    <div className="rounded-wf-md border border-wf-line bg-wf-surface p-6">
      <h1 className="text-2xl font-bold text-wf-ink">{title}</h1>
      <p className="mt-3 text-sm text-wf-ink-secondary">{message}</p>

      <dl className="mt-6 grid gap-4 sm:grid-cols-2">
        {orderReference ? (
          <div>
            <dt className="text-xs text-wf-ink-muted">Referencia del pedido</dt>
            <dd className="mt-1 text-sm font-medium text-wf-ink">{orderReference}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-xs text-wf-ink-muted">Estado</dt>
          <dd className="mt-1 text-sm font-medium text-wf-ink">
            {status === "approved"
              ? "Aprobado"
              : status === "pending"
                ? "Pendiente"
                : status === "failure"
                  ? "Rechazado / no completado"
                  : "Sin confirmar"}
          </dd>
        </div>
      </dl>

      <div className="mt-6 flex flex-wrap gap-4">
        {orderId ? (
          <Link
            href={`/mi-cuenta/pedidos/${orderId}`}
            className="inline-flex h-10 items-center rounded-wf-md bg-wf-inverse px-4 text-sm font-medium text-wf-on-inverse hover:opacity-90"
          >
            Ver resumen del pedido
          </Link>
        ) : null}
        {status === "failure" ? (
          <Link
            href="/checkout/pago"
            className="inline-flex h-10 items-center rounded-wf-md border border-wf-line px-4 text-sm font-medium text-wf-ink-secondary hover:bg-wf-canvas"
          >
            Volver al pago
          </Link>
        ) : null}
        <Link
          href="/mi-cuenta/pedidos"
          className="inline-flex h-10 items-center rounded-wf-md border border-wf-line px-4 text-sm font-medium text-wf-ink-secondary hover:bg-wf-canvas"
        >
          Ir a mis pedidos
        </Link>
      </div>
    </div>
  );
}
