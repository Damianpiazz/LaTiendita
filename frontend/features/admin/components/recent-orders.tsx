import Link from "next/link";

import { StatusBadge } from "@/features/admin/components/status-badge";
import type { AdminSummary } from "@/features/admin/types";
import { formatPrice } from "@/features/product/helpers/format-price";

/**
 * Latest orders card: header plus a six-row table.
 *
 * The sub line and the `12` badge are the store totals, not the six visible
 * rows. Rows reproduce the frame's fixed column widths and scroll sideways on
 * narrow screens.
 */
export function RecentOrders({ summary }: { summary: AdminSummary }) {
  return (
    <section className="overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface">
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-bold text-wf-ink">Últimos pedidos</h2>
          <p className="text-xs text-wf-ink-muted">
            {summary.pendingOrders} pendientes de despacho ·{" "}
            {summary.paymentsInReview} pagos en revisión
          </p>
        </div>
        <Link
          href="/admin/pedidos"
          className="text-sm font-medium text-wf-ink-secondary transition-colors hover:text-wf-ink"
        >
          Ver todos →
        </Link>
      </div>

      <div className="overflow-x-auto">
        <table aria-label="Últimos pedidos" className="w-full min-w-[720px] border-collapse">
          <thead>
            <tr className="flex h-10 items-center border-y border-wf-line bg-wf-canvas px-5 text-xs text-wf-ink-muted">
              <th scope="col" className="w-[110px] text-left font-normal">
                Pedido
              </th>
              <th scope="col" className="w-[200px] text-left font-normal">
                Cliente
              </th>
              <th scope="col" className="w-[120px] text-left font-normal">
                Fecha
              </th>
              <th scope="col" className="w-[130px] text-left font-normal">
                Estado
              </th>
              <th scope="col" className="w-[110px] text-left font-normal">
                Total
              </th>
              <th scope="col" className="flex-1 text-right font-normal">
                Acción
              </th>
            </tr>
          </thead>

          <tbody>
            {summary.recentOrders.map((order) => (
              <tr
                key={order.id}
                className="flex h-14 items-center border-b border-wf-line px-5 text-sm"
              >
                <td
                  className="w-[110px] truncate font-medium text-wf-ink"
                  title={order.id}
                >
                  {order.id}
                </td>
                <td className="w-[200px] text-wf-ink-secondary">
                  {order.customer}
                </td>
                <td className="w-[120px] text-wf-ink-muted">
                  {order.placedAt}
                </td>
                <td className="w-[130px]">
                  <StatusBadge status={order.status} />
                </td>
                <td className="w-[110px] font-medium text-wf-ink">
                  {formatPrice(order.total)}
                </td>
                <td className="flex-1 text-right">
                  <Link
                    href={`/admin/pedidos/${order.id.replace("#", "")}`}
                    className="text-wf-ink-secondary transition-colors hover:text-wf-ink"
                  >
                    Ver →
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
