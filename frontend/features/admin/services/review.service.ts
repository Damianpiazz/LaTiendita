import { isAxiosError } from "axios";
import { cookies } from "next/headers";

import { env } from "@/config/env";
import type {
  AdminReview,
  AdminReviewModerationResult,
  AdminReviews,
  AdminReviewsQuery,
  AdminReviewStatus,
} from "@/features/admin/types";
import { ACCESS_TOKEN_COOKIE } from "@/lib/auth/session";
import { httpClient } from "@/lib/http/client";

const ADMIN_REVIEWS_PAGE_SIZE = 8;
const ADMIN_REVIEWS_DEFAULT_SORT = "createdAt,desc";

/** `ReviewDto` of review-service, restricted to the admin fields. */
type ReviewDto = {
  id: string;
  productId: string | number;
  customerId: string;
  orderId?: number | null;
  rating: number;
  title: string;
  body: string;
  status: string;
  helpfulVotes: number;
  moderationReason?: string | null;
  createdAt: string;
  updatedAt: string;
};

/** Spring `Page<ReviewDto>` served by `GET /api/admin/reviews`. */
type Page<T> = {
  content: T[];
  number?: number;
  size?: number;
  totalElements?: number;
};

/**
 * The admin tree requires the Bearer token. Mock mode has no real session for
 * the moderation routes, so it declares the admin role the mock adapter expects.
 */
async function adminReviewHeaders(): Promise<Record<string, string>> {
  const jar = await cookies();
  const token = jar.get(ACCESS_TOKEN_COOKIE)?.value;

  return {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(env.useMocks ? { "X-User-Roles": "admin" } : {}),
  };
}

function mapStatus(status: string): AdminReviewStatus {
  if (status === "rejected") return "rejected";
  if (status === "pending") return "pending";
  return "approved";
}

function mapReview(dto: ReviewDto): AdminReview {
  return {
    id: dto.id,
    productId: String(dto.productId),
    customerId: dto.customerId,
    orderId: dto.orderId ?? undefined,
    rating: dto.rating,
    title: dto.title,
    body: dto.body,
    status: mapStatus(dto.status),
    helpfulVotes: dto.helpfulVotes,
    moderationReason: dto.moderationReason ?? null,
    createdAt: dto.createdAt,
    updatedAt: dto.updatedAt,
  };
}

async function countReviewsForStatus(
  status: AdminReviewStatus,
  headers: Record<string, string>,
): Promise<number> {
  const { data } = await httpClient.get<Page<ReviewDto>>("/api/admin/reviews", {
    params: { page: 0, size: 1, status },
    headers,
  });

  return data.totalElements ?? data.content.length;
}

/**
 * Reads the moderation queue and its per-status counters.
 *
 * The gateway has no aggregate endpoint for the tabs, so the three counters are
 * one cheap `size=1` request each, issued together with the visible page.
 */
export async function getAdminReviews(
  query: AdminReviewsQuery = {},
): Promise<AdminReviews> {
  const headers = await adminReviewHeaders();
  const size = query.size ?? ADMIN_REVIEWS_PAGE_SIZE;
  const uiPage = query.page ?? 1;
  const params: Record<string, string | number> = {
    page: Math.max(0, uiPage - 1),
    size,
    sort: query.sort ?? ADMIN_REVIEWS_DEFAULT_SORT,
  };

  if (query.status && query.status !== "todos") {
    params.status = query.status;
  }
  if (query.productId) {
    params.productId = query.productId;
  }

  const [list, approved, rejected, pending] = await Promise.all([
    httpClient.get<Page<ReviewDto>>("/api/admin/reviews", { params, headers }),
    countReviewsForStatus("approved", headers),
    countReviewsForStatus("rejected", headers),
    countReviewsForStatus("pending", headers),
  ]);

  const items = (list.data.content ?? []).map(mapReview);

  return {
    items,
    pageSize: list.data.size ?? size,
    total: list.data.totalElements ?? items.length,
    counts: {
      all: approved + rejected + pending,
      approved,
      rejected,
      pending,
    },
  };
}

function moderationError(error: unknown): string {
  const status = isAxiosError(error) ? error.response?.status : undefined;

  if (status === 400) {
    return "Ingresá un motivo para dar de baja la reseña.";
  }
  if (status === 409) {
    return "La reseña cambió de estado. Actualizá la lista e intentá de nuevo.";
  }
  if (status === 403) {
    return "No tenés permisos para moderar reseñas.";
  }
  if (status === 404) {
    return "La reseña ya no existe.";
  }

  return "No pudimos guardar el cambio. Intentá de nuevo.";
}

/** Publishes or takes down a review; the backend owns the valid transitions. */
export async function moderateAdminReview(
  reviewId: string,
  status: Exclude<AdminReviewStatus, "pending">,
  reason?: string,
): Promise<AdminReviewModerationResult> {
  const headers = await adminReviewHeaders();
  const body: { status: string; reason?: string } = { status };
  const trimmedReason = reason?.trim();

  if (trimmedReason) {
    body.reason = trimmedReason;
  }

  try {
    const { data } = await httpClient.patch<ReviewDto>(
      `/api/admin/reviews/${encodeURIComponent(reviewId)}/status`,
      body,
      { headers },
    );

    return { ok: true, review: mapReview(data) };
  } catch (error) {
    return { ok: false, error: moderationError(error) };
  }
}
