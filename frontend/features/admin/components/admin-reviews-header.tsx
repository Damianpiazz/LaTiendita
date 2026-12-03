import type { AdminReviews } from "@/features/admin/types";

/** Page header of the reviews screen: title and the moderation counters. */
export function AdminReviewsHeader({ reviews }: { reviews: AdminReviews }) {
  const { counts } = reviews;
  const summary = [
    `${counts.all} ${counts.all === 1 ? "reseña" : "reseñas"}`,
    `${counts.approved} ${counts.approved === 1 ? "publicada" : "publicadas"}`,
    `${counts.rejected} ${counts.rejected === 1 ? "dada de baja" : "dadas de baja"}`,
    `${counts.pending} ${counts.pending === 1 ? "pendiente" : "pendientes"}`,
  ].join(" · ");

  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-wf-ink">Reseñas</h1>
        <p className="text-sm text-wf-ink-muted">{summary}</p>
      </div>
    </header>
  );
}
