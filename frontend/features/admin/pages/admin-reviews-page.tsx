import { AdminReviewsWorkspace } from "@/features/admin/components/admin-reviews-workspace";
import { getAdminReviews } from "@/features/admin/services/review.service";

/**
 * Admin reviews screen. The server loads the first page and its counters from
 * the gateway; the client workspace owns filters, sort, pagination and
 * moderation.
 */
export async function AdminReviewsPage() {
  const reviews = await getAdminReviews();

  return <AdminReviewsWorkspace initialReviews={reviews} />;
}
