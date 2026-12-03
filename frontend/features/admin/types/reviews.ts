/** Moderation state of a review in the admin queue. */
export type AdminReviewStatus = "approved" | "rejected" | "pending";

/** Status tab selection; `todos` sends no `status` query param. */
export type AdminReviewStatusFilter = "todos" | AdminReviewStatus;

/** One row of the admin reviews table. */
export type AdminReview = {
  id: string;
  /** Numeric product id of the gateway, kept as a string for display. */
  productId: string;
  customerId: string;
  orderId?: number;
  rating: number;
  title: string;
  body: string;
  status: AdminReviewStatus;
  helpfulVotes: number;
  /** Set only when the review was taken down; required for `rejected`. */
  moderationReason?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Per-status totals used by the header line and the filter tabs. */
export type AdminReviewsCounts = {
  all: number;
  approved: number;
  rejected: number;
  pending: number;
};

/** `GET /api/admin/reviews` page plus the tab counters. */
export type AdminReviews = {
  items: AdminReview[];
  pageSize: number;
  total: number;
  counts: AdminReviewsCounts;
};

/** Query of the moderation screen; page is 1-based for the UI. */
export type AdminReviewsQuery = {
  page?: number;
  size?: number;
  status?: AdminReviewStatusFilter;
  sort?: string;
  productId?: string;
};

/** Outcome of a moderation write, surfaced by the popup. */
export type AdminReviewModerationResult =
  | { ok: true; review: AdminReview }
  | { ok: false; error: string };
