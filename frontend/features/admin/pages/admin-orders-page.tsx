import { AdminOrdersWorkspace } from "@/features/admin/components/admin-orders-workspace";
import { adminRangeLabel, ADMIN_RANGE_DEFAULT_DAYS } from "@/features/admin/helpers/admin-range";
import {
  ADMIN_ORDERS_DEFAULT_SORT,
  ADMIN_ORDERS_PAGE_SIZE,
  getAdminOrders,
} from "@/features/admin/services/admin.service";
import type { AdminOrders } from "@/features/admin/types";

function emptyOrders(days: number): AdminOrders {
  return {
    items: [],
    pageSize: ADMIN_ORDERS_PAGE_SIZE,
    totalOrders: 0,
    pendingDispatch: 0,
    cancelledInPeriod: 0,
    statusCounts: {
      todos: 0,
      pendiente: 0,
      pagado: 0,
      enviado: 0,
      entregado: 0,
      cancelado: 0,
    },
    rangeLabel: adminRangeLabel(days),
  };
}

/** `Admin Pedidos Wireframe` wired to real backend through the admin adapter. */
export async function AdminOrdersPage({
  initialQuery = {},
}: {
  initialQuery?: { q?: string; days?: number };
} = {}) {
  const days = initialQuery.days ?? ADMIN_RANGE_DEFAULT_DAYS;
  try {
    const orders = await getAdminOrders({
      page: 1,
      size: ADMIN_ORDERS_PAGE_SIZE,
      sort: ADMIN_ORDERS_DEFAULT_SORT,
      ...initialQuery,
    });

    return <AdminOrdersWorkspace initialOrders={orders} initialQuery={initialQuery} />;
  } catch {
    return <AdminOrdersWorkspace initialOrders={emptyOrders(days)} initialQuery={initialQuery} />;
  }
}
