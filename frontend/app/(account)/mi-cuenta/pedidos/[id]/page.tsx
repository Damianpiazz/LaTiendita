import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";
import { OrderStatusBadge } from "@/features/customer/components/order-status-badge";
import { getCustomerOrder } from "@/features/order/services/order.service";
import type { CustomerOrderDetail } from "@/features/order/types/order";
import { mapOrderStatus } from "@/lib/customers/profile";
import { formatPrice } from "@/features/product/helpers/format-price";

export const metadata: Metadata = {
  title: "Detalle del pedido",
};

type PageProps = {
  params: Promise<{ id: string }>;
};

const DATE_FORMATTER = new Intl.DateTimeFormat("es-AR", {
  dateStyle: "medium",
  timeStyle: "short",
});

const SHORT_DATE_FORMATTER = new Intl.DateTimeFormat("es-AR", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function displayDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : DATE_FORMATTER.format(date);
}

function displayShortDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : SHORT_DATE_FORMATTER.format(date);
}

function orderLabel(order: CustomerOrderDetail): string {
  return order.orderNumber?.trim() || `#${order.id}`;
}

type TimelineStep = {
  label: string;
  date: string;
  state: "done" | "current" | "pending" | "cancelled";
};

function buildTimeline(order: CustomerOrderDetail): TimelineStep[] {
  const status = order.status.trim().toUpperCase();
  const cancelled = status === "CANCELLED";
  const paid = ["PAID", "SHIPPED", "DELIVERED"].includes(status);
  const shipped = ["SHIPPED", "DELIVERED"].includes(status);
  const delivered = status === "DELIVERED";
  const created = displayShortDateTime(order.createdAt);
  const updated = displayShortDateTime(order.updatedAt);

  const steps: TimelineStep[] = [
    { label: "Pedido realizado", date: created, state: "done" },
    {
      label: "Pago confirmado",
      date: paid ? updated : "—",
      state: paid ? "done" : cancelled ? "cancelled" : "pending",
    },
    {
      label: "En preparación",
      date: paid && !shipped && !cancelled ? "En curso" : shipped ? updated : "—",
      state: shipped ? "done" : paid && !cancelled ? "current" : cancelled ? "cancelled" : "pending",
    },
    {
      label: "Despachado",
      date: shipped ? updated : "—",
      state: delivered ? "done" : shipped ? "current" : cancelled ? "cancelled" : "pending",
    },
    {
      label: "Entregado",
      date: delivered ? updated : "—",
      state: delivered ? "done" : cancelled ? "cancelled" : "pending",
    },
  ];

  if (cancelled) {
    steps.push({ label: "Cancelado", date: updated, state: "cancelled" });
  }

  return steps;
}

export default function OrderDetailPage({ params }: PageProps) {
  return (
    <Suspense fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}>
      <OrderDetailContent paramsPromise={params} />
    </Suspense>
  );
}

async function OrderDetailContent({ paramsPromise }: { paramsPromise: PageProps["params"] }) {
  const { id } = await paramsPromise;
  const order = await getCustomerOrder(id);

  if (!order) {
    return (
      <AccountPageShell
        title={`Pedido #${id}`}
        description="Detalle de la compra seleccionada."
      >
        <p className="rounded-wf-md border border-wf-line bg-wf-surface p-10 text-center text-sm text-wf-ink-muted">
          No encontramos ese pedido entre tus compras.
        </p>
        <Link
          href="/mi-cuenta/pedidos"
          className="self-start text-sm font-medium text-wf-ink-secondary underline-offset-2 hover:text-wf-ink hover:underline"
        >
          ← Volver a mis pedidos
        </Link>
      </AccountPageShell>
    );
  }

  const label = orderLabel(order);
  const status = mapOrderStatus(order.status);
  const itemsCount = order.items.reduce((sum, item) => sum + item.quantity, 0);
  const timeline = buildTimeline(order);

  return (
    <AccountPageShell
      title={`Pedido ${label}`}
      description="Resumen de la compra, productos y estado actual."
    >
      <div className="flex flex-col gap-6">
        <div className="grid gap-4 rounded-wf-md border border-wf-line bg-wf-surface p-5 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <span className="block text-xs text-wf-ink-muted">Número de pedido</span>
            <span className="text-sm font-medium text-wf-ink">{label}</span>
          </div>
          <div>
            <span className="block text-xs text-wf-ink-muted">Fecha</span>
            <span className="text-sm text-wf-ink">{displayDateTime(order.createdAt)}</span>
          </div>
          <div>
            <span className="block text-xs text-wf-ink-muted">Estado</span>
            <div className="mt-1">
              <OrderStatusBadge status={status} />
            </div>
          </div>
          <div>
            <span className="block text-xs text-wf-ink-muted">Total</span>
            <span className="text-sm font-medium text-wf-ink">{formatPrice(order.total)}</span>
            <p className="mt-1 text-xs text-wf-ink-muted">
              {itemsCount} {itemsCount === 1 ? "unidad" : "unidades"}
            </p>
          </div>
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <section className="overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface">
            <div className="flex items-center justify-between gap-4 border-b border-wf-line bg-wf-canvas px-5 py-4">
              <h2 className="text-base font-semibold text-wf-ink">Productos</h2>
              <span className="text-xs text-wf-ink-muted">
                {order.items.length} {order.items.length === 1 ? "ítem" : "ítems"}
              </span>
            </div>

            <div className="overflow-x-auto">
              <div className="min-w-[560px]">
                <div className="flex h-10 items-center border-b border-wf-line bg-wf-canvas px-5 text-xs text-wf-ink-muted">
                  <span className="flex-1">Producto</span>
                  <span className="w-28">SKU</span>
                  <span className="w-20 text-center">Cant.</span>
                  <span className="w-28 text-right">Precio</span>
                  <span className="w-28 text-right">Subtotal</span>
                </div>

                {order.items.length === 0 ? (
                  <p className="p-5 text-sm text-wf-ink-muted">Sin productos registrados.</p>
                ) : (
                  order.items.map((item) => (
                    <div
                      key={`${item.productId}-${item.sku ?? ""}`}
                      className="flex items-center gap-4 border-b border-wf-line px-5 py-4 text-sm last:border-b-0"
                    >
                      <span className="min-w-0 flex-1 text-wf-ink">{item.productTitle}</span>
                      <span className="w-28 truncate text-wf-ink-muted" title={item.sku ?? undefined}>
                        {item.sku?.trim() || "—"}
                      </span>
                      <span className="w-20 text-center text-wf-ink-muted">{item.quantity}</span>
                      <span className="w-28 text-right text-wf-ink-muted">{formatPrice(item.unitPrice)}</span>
                      <span className="w-28 text-right font-medium text-wf-ink">{formatPrice(item.subtotal)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>

          <div className="flex flex-col gap-6">
            <section className="rounded-wf-md border border-wf-line bg-wf-surface p-5">
              <h2 className="text-base font-semibold text-wf-ink">Resumen</h2>
              <div className="mt-4 flex flex-col gap-3 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-wf-ink-muted">Productos ({itemsCount})</span>
                  <span className="text-wf-ink">{formatPrice(order.total)}</span>
                </div>
                <div className="border-t border-wf-line pt-3">
                  <div className="flex items-center justify-between gap-4">
                    <span className="font-semibold text-wf-ink">Total</span>
                    <span className="font-semibold text-wf-ink">{formatPrice(order.total)}</span>
                  </div>
                </div>
              </div>
              <p className="mt-4 text-xs text-wf-ink-muted">
                Última actualización: {displayDateTime(order.updatedAt)}
              </p>
            </section>

            <section className="rounded-wf-md border border-wf-line bg-wf-surface p-5">
              <h2 className="text-base font-semibold text-wf-ink">Estado del pedido</h2>
              <div className="mt-4 flex flex-col">
                {timeline.map((step, index) => (
                  <div key={step.label} className="flex gap-4">
                    <div className="flex w-4 flex-col items-center">
                      <span
                        className={[
                          "mt-1 h-2.5 w-2.5 rounded-full",
                          step.state === "done" ? "bg-green-700" : "",
                          step.state === "current" ? "bg-wf-ink" : "",
                          step.state === "pending" ? "bg-wf-line-strong" : "",
                          step.state === "cancelled" ? "bg-red-500" : "",
                        ].join(" ")}
                      />
                      {index < timeline.length - 1 ? <span className="mt-1 h-full min-h-8 w-px bg-wf-line" /> : null}
                    </div>
                    <div className="pb-4">
                      <p className={step.state === "pending" ? "text-sm text-wf-ink-muted" : "text-sm font-medium text-wf-ink"}>
                        {step.label}
                      </p>
                      <p className="mt-1 text-xs text-wf-ink-muted">{step.date}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>

        {order.cancelReason ? (
          <p className="rounded-wf-md border border-wf-line bg-wf-surface p-5 text-sm text-wf-ink-secondary">
            <span className="font-medium text-wf-ink">Motivo de cancelación:</span> {order.cancelReason}
          </p>
        ) : null}

        <div className="flex flex-wrap gap-4">
          <Link
            href="/mi-cuenta/pedidos"
            className="text-sm font-medium text-wf-ink-secondary underline-offset-2 hover:text-wf-ink hover:underline"
          >
            ← Volver a mis pedidos
          </Link>
          <Link
            href="/productos"
            className="text-sm font-medium text-wf-ink-secondary underline-offset-2 hover:text-wf-ink hover:underline"
          >
            Ver productos
          </Link>
        </div>
      </div>
    </AccountPageShell>
  );
}
