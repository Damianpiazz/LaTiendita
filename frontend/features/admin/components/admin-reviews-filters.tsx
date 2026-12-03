import type {
  AdminReviews,
  AdminReviewStatusFilter,
} from "@/features/admin/types";
import { cn } from "@/lib/utils";

const tabs: { status: AdminReviewStatusFilter; label: string }[] = [
  { status: "todos", label: "Todos" },
  { status: "approved", label: "Publicadas" },
  { status: "rejected", label: "Dadas de baja" },
  { status: "pending", label: "Pendientes" },
];

function tabCounts(reviews: AdminReviews): Record<AdminReviewStatusFilter, number> {
  return {
    todos: reviews.counts.all,
    approved: reviews.counts.approved,
    rejected: reviews.counts.rejected,
    pending: reviews.counts.pending,
  };
}

type AdminReviewsFiltersProps = {
  reviews: AdminReviews;
  status: AdminReviewStatusFilter;
  sort: string;
  onStatusChange: (status: AdminReviewStatusFilter) => void;
  onSortChange: () => void;
};

/** Status tabs with counters and the date order control above the table. */
export function AdminReviewsFilters({
  reviews,
  status,
  sort,
  onStatusChange,
  onSortChange,
}: AdminReviewsFiltersProps) {
  const counts = tabCounts(reviews);
  const ascending = sort.endsWith(",asc");

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((tab) => {
          const active = tab.status === status;

          return (
            <button
              key={tab.status}
              type="button"
              aria-current={active ? "true" : undefined}
              onClick={() => onStatusChange(tab.status)}
              className={cn(
                "flex h-10 items-center gap-2 rounded-full px-4 text-sm transition-colors",
                active
                  ? "bg-wf-inverse font-medium text-wf-on-inverse"
                  : "border border-wf-line-strong bg-wf-surface text-wf-ink-secondary hover:bg-wf-canvas",
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  "text-xs font-bold",
                  active ? "text-wf-on-inverse" : "text-wf-ink-muted",
                )}
              >
                {counts[tab.status]}
              </span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onSortChange}
        className="text-sm font-medium text-wf-ink-secondary transition-colors hover:text-wf-ink"
      >
        {`Ordenar: Fecha ${ascending ? "↑" : "↓"}`}
      </button>
    </div>
  );
}
