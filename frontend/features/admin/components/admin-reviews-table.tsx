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
        <table aria-label="Reseñas" className="w-full min-w-[1096px] border-collapse">
          <thead>
            <tr className="flex h-10 items-center border-b border-wf-line bg-wf-canvas px-5 text-xs text-wf-ink-muted">
              <th scope="col" className="w-[380px] text-left font-normal">
                Reseña
              </th>
              <th scope="col" className="w-[110px] text-left font-normal">
                Producto
              </th>
              <th scope="col" className="w-[150px] text-left font-normal">
                Cliente
              </th>
              <th scope="col" className="w-[80px] text-left font-normal">
                Rating
              </th>
              <th scope="col" className="w-[120px] text-left font-normal">
                Fecha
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
            {reviews.items.map((review) => (
              <tr
                key={review.id}
                className="flex min-h-16 items-center border-b border-wf-line px-5 text-sm last:border-b-0"
              >
                <td className="flex w-[380px] min-w-0 flex-col gap-1 py-3">
                  <span className="truncate font-medium text-wf-ink">
                    {review.title}
                  </span>
                  <span className="truncate text-xs text-wf-ink-muted">
                    {review.body}
                  </span>
                </td>
                <td className="w-[110px] text-wf-ink-secondary">
                  {`#${review.productId}`}
                </td>
                <td className="w-[150px] truncate text-wf-ink-secondary">
                  {review.customerId}
                </td>
                <td className="w-[80px] text-wf-ink-secondary">
                  {`${review.rating}★`}
                </td>
                <td className="w-[120px] text-wf-ink-muted">
                  {formatReviewDate(review.createdAt)}
                </td>
                <td className="w-[140px]">
                  <AdminReviewStatusBadge status={review.status} />
                </td>
                <td className="flex flex-1 justify-end gap-4 font-medium text-wf-ink-secondary">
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
