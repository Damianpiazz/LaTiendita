"use server";

import { revalidatePath } from "next/cache";

import {
  getAdminReviews,
  moderateAdminReview as moderateReview,
} from "@/features/admin/services/review.service";
import type {
  AdminReviewModerationResult,
  AdminReviews,
  AdminReviewsQuery,
} from "@/features/admin/types";

export type {
  AdminReviewModerationResult,
  AdminReviews,
  AdminReviewsQuery,
} from "@/features/admin/types";

/** Reads the moderation queue from the gateway. */
export async function listAdminReviews(
  query: AdminReviewsQuery = {},
): Promise<AdminReviews> {
  return getAdminReviews(query);
}

/**
 * Moderates one review and refreshes every surface that reads its status:
 * the moderation queue, the product pages and the customer's review list.
 */
export async function moderateAdminReview(
  reviewId: string,
  status: "approved" | "rejected",
  reason?: string,
): Promise<AdminReviewModerationResult> {
  const result = await moderateReview(reviewId, status, reason);

  if (result.ok) {
    revalidatePath("/admin/resenas");
    revalidatePath("/productos", "layout");
    revalidatePath("/mi-cuenta");
  }

  return result;
}
