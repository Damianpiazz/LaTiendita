import { AdminReviewStatusBadge } from "@/features/admin/components/admin-review-status-badge";
import type { AdminReview, AdminReviews } from "@/features/admin/types";
import { formatReviewDate } from "@/features/review/helpers/format-review-date";

/**
 * Moderation queue of the reviews screen. Each row opens the detail popup and,
 * when the review is published, offers the takedown action.
 */
export function AdminReviewsTable({
  reviews,
  onView,
  onTakedown,
}: {
  reviews: AdminReviews;
  onView: (review: AdminReview) => void;
  onTakedown: (review: AdminReview) => void;
}) {
  return (
    <section className="overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface">
      <div className="overflow-x-auto">
        <div role="table" aria-label="Reseñas" className="min-w-[1096px]">
          <div
            role="row"
            className="flex h-10 items-center border-b border-wf-line bg-wf-canvas px-5 text-xs text-wf-ink-muted"
          >
            <div role="columnheader" className="w-[380px]">
              Reseña
            </div>
            <div role="columnheader" className="w-[110px]">
              Producto
            </div>
            <div role="columnheader" className="w-[150px]">
              Cliente
            </div>
            <div role="columnheader" className="w-[80px]">
              Rating
            </div>
            <div role="columnheader" className="w-[120px]">
              Fecha
            </div>
            <div role="columnheader" className="w-[140px]">
              Estado
            </div>
            <div role="columnheader" className="flex-1 text-right">
              Acciones
            </div>
          </div>

          {reviews.items.map((review) => (
            <div
              key={review.id}
              role="row"
              className="flex min-h-16 items-center border-b border-wf-line px-5 text-sm last:border-b-0"
            >
              <div
                role="cell"
                className="flex w-[380px] min-w-0 flex-col gap-1 py-3"
              >
                <span className="truncate font-medium text-wf-ink">
                  {review.title}
                </span>
                <span className="truncate text-xs text-wf-ink-muted">
                  {review.body}
                </span>
              </div>
              <div role="cell" className="w-[110px] text-wf-ink-secondary">
                {`#${review.productId}`}
              </div>
              <div role="cell" className="w-[150px] truncate text-wf-ink-secondary">
                {review.customerId}
              </div>
              <div role="cell" className="w-[80px] text-wf-ink-secondary">
                {`${review.rating}★`}
              </div>
              <div role="cell" className="w-[120px] text-wf-ink-muted">
                {formatReviewDate(review.createdAt)}
              </div>
              <div role="cell" className="w-[140px]">
                <AdminReviewStatusBadge status={review.status} />
              </div>
              <div
                role="cell"
                className="flex flex-1 justify-end gap-4 font-medium text-wf-ink-secondary"
              >
                <button
                  type="button"
                  onClick={() => onView(review)}
                  className="transition-colors hover:text-wf-ink"
                >
                  Ver
                </button>
                {review.status === "approved" ? (
                  <button
                    type="button"
                    onClick={() => onTakedown(review)}
                    className="transition-colors hover:text-wf-ink"
                  >
                    Dar de baja
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
