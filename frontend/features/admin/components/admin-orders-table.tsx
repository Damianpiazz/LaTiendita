"use client";

import { StatusBadge } from "@/features/admin/components/status-badge";
import type {
  AdminOrder,
  AdminOrders,
  AdminPaymentMethod,
} from "@/features/admin/types";
import { formatPrice } from "@/features/product/helpers/format-price";

const paymentLabels: Record<AdminPaymentMethod, string> = {
  "mercado-pago": "Mercado Pago",
  transferencia: "Transferencia",
  efectivo: "Efectivo",
  "—": "—",
};

const SORT_OPTIONS = [
  { value: "createdAt,desc", label: "Más recientes ↓" },
  { value: "createdAt,asc", label: "Más antiguos ↑" },
  { value: "total,desc", label: "Mayor total ↓" },
  { value: "total,asc", label: "Menor total ↑" },
];

type Props = {
  orders: AdminOrders;
  q: string;
  sort: string;
  loading: boolean;
  loadError: string | null;
  onSearchChange: (value: string) => void;
  onSortChange: (value: string) => void;
  onSelect: (order: AdminOrder) => void;
};

/** Orders card: header with live search and sort, 40px head and 64px rows. */
export function AdminOrdersTable({
  orders,
  q,
  sort,
  loading,
  loadError,
  onSearchChange,
  onSortChange,
  onSelect,
}: Props) {
  return (
    <section className="overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface">
      <div className="flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-bold text-wf-ink">Todos los pedidos</h2>
          <p className="text-xs text-wf-ink-muted">
            {orders.totalOrders} pedidos · {orders.cancelledInPeriod} cancelados en
            el período
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <search
            className="flex h-10 w-full items-center rounded-wf-sm border border-wf-line-strong bg-wf-surface px-4 sm:w-[280px]"
          >
            <label htmlFor="admin-orders-search" className="sr-only">
              Buscar pedidos
            </label>
            <input
              id="admin-orders-search"
              type="search"
              value={q}
              disabled={loading}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Buscar por pedido, cliente o email..."
              className="h-full w-full bg-transparent text-sm text-wf-ink outline-none placeholder:text-wf-ink-placeholder disabled:opacity-60"
            />
          </search>
          <label htmlFor="admin-orders-sort" className="text-sm font-medium text-wf-ink-secondary">
            Ordenar:
          </label>
          <select
            id="admin-orders-sort"
            aria-label="Ordenar pedidos"
            value={sort}
            onChange={(event) => onSortChange(event.target.value)}
            className="bg-transparent text-sm font-medium text-wf-ink-secondary outline-none"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadError ? (
        <p className="px-5 pb-4 text-sm text-red-600" role="alert">
          {loadError}
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <table aria-label="Pedidos" className="w-full min-w-[1096px] border-collapse">
          <thead>
            <tr className="flex h-10 items-center border-y border-wf-line bg-wf-canvas px-5 text-xs text-wf-ink-muted">
              <th scope="col" className="w-[110px] text-left font-normal">
                Pedido
              </th>
              <th scope="col" className="w-[240px] text-left font-normal">
                Cliente
              </th>
              <th scope="col" className="w-[130px] text-left font-normal">
                Fecha
              </th>
              <th scope="col" className="w-[100px] text-left font-normal">
                Artículos
              </th>
              <th scope="col" className="w-[130px] text-left font-normal">
                Pago
              </th>
              <th scope="col" className="w-[110px] text-left font-normal">
                Total
              </th>
              <th scope="col" className="w-[140px] text-left font-normal">
                Estado
              </th>
              <th scope="col" className="flex-1 text-right font-normal">
                Acciones
              </th>
            </tr>
          </thead>

          <tbody>
            {orders.items.map((order) => (
              <tr
                key={order.id}
                className="flex h-16 items-center border-b border-wf-line px-5 text-sm last:border-b-0"
              >
                <td
                  title={order.id}
                  className="w-[110px] min-w-0 truncate font-medium text-wf-ink"
                >
                  {order.id}
                </td>

                <td className="flex w-[240px] min-w-0 flex-col gap-1">
                  <span className="truncate font-medium text-wf-ink">
                    {order.customer}
                  </span>
                  <span className="truncate text-xs text-wf-ink-muted">
                    {order.email}
                  </span>
                </td>

                <td className="w-[130px] text-wf-ink-muted">
                  {order.placedAt}
                </td>
                <td className="w-[100px] text-wf-ink-secondary">
                  {order.itemCount} artículo{order.itemCount === 1 ? "" : "s"}
                </td>
                <td className="w-[130px] text-wf-ink-secondary">
                  {paymentLabels[order.payment]}
                </td>
                <td className="w-[110px] font-medium text-wf-ink">
                  {formatPrice(order.total)}
                </td>
                <td className="w-[140px]">
                  <StatusBadge status={order.status} />
                </td>
                <td className="flex flex-1 justify-end font-medium text-wf-ink-secondary">
                  <button
                    type="button"
                    onClick={() => onSelect(order)}
                    aria-label={`Ver detalle del pedido ${order.id}`}
                    className="underline-offset-2 hover:text-wf-ink hover:underline"
                  >
                    Ver detalle →
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
