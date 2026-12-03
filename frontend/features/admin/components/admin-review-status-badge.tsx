import type { AdminReviewStatus } from "@/features/admin/types";
import { cn } from "@/lib/utils";

const statusStyles: Record<
  AdminReviewStatus,
  { label: string; className: string }
> = {
  approved: {
    label: "Publicada",
    className: "border border-wf-inverse bg-wf-inverse text-wf-on-inverse",
  },
  rejected: {
    label: "Dada de baja",
    className: "border border-wf-line-strong bg-wf-surface text-wf-ink-muted",
  },
  pending: {
    label: "Pendiente",
    className: "border border-wf-subtle bg-wf-subtle text-wf-ink-secondary",
  },
};

/** 24px pill of the reviews table, in its three moderation states. */
export function AdminReviewStatusBadge({
  status,
}: {
  status: AdminReviewStatus;
}) {
  const style = statusStyles[status];

  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-wf-xs px-2 text-xs font-medium",
        style.className,
      )}
    >
      {style.label}
    </span>
  );
}
