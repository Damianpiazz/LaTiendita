import Link from "next/link";

import { ClientStatusBadge } from "@/features/admin/components/client-status-badge";
import type { AdminClients } from "@/features/admin/types";
import { formatPrice } from "@/features/product/helpers/format-price";

/**
 * Clients card: the 40px head and eight 64px rows.
 *
 * The frame draws no card header here (unlike products and orders), so the
 * card starts with the table head: 552 = 40 + 8 × 64. Column widths are the
 * frame's and the wrapper scrolls sideways under 1096px. `Ver →` now opens the
 * same route with a `customer` query param that the server page resolves.
 */
export function AdminClientsTable({ clients }: { clients: AdminClients }) {
  return (
    <section className="overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface">
      <div className="overflow-x-auto">
        <table aria-label="Clientes" className="w-full min-w-[1096px] border-collapse">
          <thead>
            <tr className="flex h-10 items-center border-b border-wf-line bg-wf-canvas px-5 text-xs text-wf-ink-muted">
              <th scope="col" className="w-[340px] text-left font-normal">
                Cliente
              </th>
              <th scope="col" className="w-[150px] text-left font-normal">
                Teléfono
              </th>
              <th scope="col" className="w-[90px] text-left font-normal">
                Pedidos
              </th>
              <th scope="col" className="w-[140px] text-left font-normal">
                Total gastado
              </th>
              <th scope="col" className="w-[140px] text-left font-normal">
                Última compra
              </th>
              <th scope="col" className="w-[130px] text-left font-normal">
                Estado
              </th>
              <th scope="col" className="flex-1 text-right font-normal">
                Acciones
              </th>
            </tr>
          </thead>

          <tbody>
            {clients.items.map((client) => {
              const customerId = client.customerId ?? client.email;

              return (
                <tr
                  key={customerId}
                  className="flex h-16 items-center border-b border-wf-line px-5 text-sm last:border-b-0"
                >
                  <td className="flex w-[340px] min-w-0 items-center gap-3">
                    <span
                      aria-hidden
                      className="flex size-9 shrink-0 items-center justify-center rounded-full bg-wf-subtle text-xs font-bold text-wf-ink-secondary"
                    >
                      {client.initials}
                    </span>
                    <span className="flex min-w-0 flex-col gap-1">
                      <span className="truncate font-medium text-wf-ink">
                        {client.name}
                      </span>
                      <span className="truncate text-xs text-wf-ink-muted">
                        {client.email}
                      </span>
                    </span>
                  </td>

                  <td className="w-[150px] text-wf-ink-secondary">
                    {client.phone}
                  </td>
                  <td className="w-[90px] text-wf-ink-secondary">
                    {client.orderCount}
                  </td>
                  <td className="w-[140px] font-medium text-wf-ink">
                    {formatPrice(client.totalSpent)}
                  </td>
                  <td className="w-[140px] text-wf-ink-muted">
                    {client.lastPurchase}
                  </td>
                  <td className="w-[130px]">
                    <ClientStatusBadge status={client.status} />
                  </td>
                  <td className="flex flex-1 justify-end font-medium text-wf-ink-secondary">
                    <Link
                      href={`/admin/clientes?customer=${encodeURIComponent(customerId)}`}
                      className="transition-colors hover:text-wf-ink"
                    >
                      Ver →
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
