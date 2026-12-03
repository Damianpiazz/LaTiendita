import { MockHttpError } from "@/mocks/adapter";
import type {
  Review,
  ReviewDistribution,
  ReviewSummary,
  StarRating,
} from "@/features/review/types";

import { customerReviewsApi } from "./customer";

const emptyDistribution: ReviewDistribution = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };

/** `GET /reviews/summary` seed. Only the target product has reviews in the wireframe. */
export const reviewSummaries: Record<string, ReviewSummary> = {
  "auriculares-inalambricos": {
    productId: "auriculares-inalambricos",
    average: 4.8,
    count: 124,
    distribution: { 5: 96, 4: 18, 3: 6, 2: 3, 1: 1 },
  },
};

/** The two cards the wireframe shows; the other 122 reviews are not rendered. */
export const reviews: Review[] = [
  {
    id: "review-maria-g",
    productId: "auriculares-inalambricos",
    author: "María G.",
    createdAt: "2026-10-12",
    rating: 5,
    title: "Excelente sonido",
    body: "La batería dura lo que dice y la cancelación de ruido funciona muy bien en el subte. Los usé todo el día y no me dolieron.",
    verified: true,
    helpfulCount: 18,
    notHelpfulCount: 2,
  },
  {
    id: "review-lucas-p",
    productId: "auriculares-inalambricos",
    author: "Lucas P.",
    createdAt: "2026-09-28",
    rating: 4,
    title: "Muy buenos, la funda podría mejorar",
    body: "Son cómodos y el sonido está muy bien por el precio. La funda de transporte es medio floja, pero por todo lo demás va perfecto.",
    verified: true,
    helpfulCount: 9,
    notHelpfulCount: 2,
  },
];

type MockReviewRecord = Review & {
  status: string;
  moderationReason?: string;
  customerId: string;
  orderId: number;
};

type OwnReviewDto = {
  id: string;
  productId: string | number;
  title: string;
  status: string;
  createdAt: string;
};

type CreateReviewInput = {
  productId: string | number;
  rating: number;
  title: string;
  body: string;
  customerId: string;
};

const PRODUCT_IDS: Record<string, number> = {
  "auriculares-inalambricos": 7,
  "lampara-de-mesa": 12,
  "mochila-urbana": 18,
};

const SLUG_BY_API_ID = new Map(
  Object.entries(PRODUCT_IDS).map(([slug, id]) => [String(id), slug]),
);

/** The only product present in an eligible mock order (`#1042`, DELIVERED). */
const PURCHASED_PRODUCT_IDS = new Set(["auriculares-inalambricos"]);

function cloneSummary(summary: ReviewSummary): ReviewSummary {
  return { ...summary, distribution: { ...summary.distribution } };
}

function seedRecords(): MockReviewRecord[] {
  return reviews.map((review, index) => ({
    ...review,
    status: "approved",
    customerId: `seed-customer-${index}`,
    orderId: 1042,
  }));
}

let reviewStore: MockReviewRecord[] = seedRecords();
let summaryStore: Record<string, ReviewSummary> = Object.fromEntries(
  Object.entries(reviewSummaries).map(([key, summary]) => [key, cloneSummary(summary)]),
);
let ownReviewStore: OwnReviewDto[] = customerReviewsApi.map((review) => ({ ...review }));
const helpfulVoters = new Map<string, Set<string>>();
let nextReviewNumber = 1;

/** Restores the wireframe seed between tests or mock sessions. */
export function resetReviewsMock(): void {
  reviewStore = seedRecords();
  summaryStore = Object.fromEntries(
    Object.entries(reviewSummaries).map(([key, summary]) => [key, cloneSummary(summary)]),
  );
  ownReviewStore = customerReviewsApi.map((review) => ({ ...review }));
  helpfulVoters.clear();
  nextReviewNumber = 1;
}

function normalizeProductId(productId: string | number): string {
  const value = String(productId).trim();

  return SLUG_BY_API_ID.get(value) ?? value;
}

function apiProductId(productId: string): string | number {
  return PRODUCT_IDS[productId] ?? productId;
}

function roundAverage(value: number): number {
  return Math.round(value * 100) / 100;
}

function adjustSummary(productId: string, rating: StarRating, delta: 1 | -1): void {
  const summary = summaryStore[productId] ?? {
    productId,
    average: 0,
    count: 0,
    distribution: { ...emptyDistribution },
  };
  const nextCount = Math.max(0, summary.count + delta);
  const weighted = summary.average * summary.count + delta * rating;

  summaryStore[productId] = {
    ...summary,
    count: nextCount,
    average: nextCount === 0 ? 0 : roundAverage(weighted / nextCount),
    distribution: {
      ...summary.distribution,
      [rating]: Math.max(0, summary.distribution[rating] + delta),
    },
  };
}

export function getReviewSummaryMock(productId: string): ReviewSummary {
  const key = normalizeProductId(productId);

  return cloneSummary(
    summaryStore[key] ?? {
      productId: key,
      average: 0,
      count: 0,
      distribution: { ...emptyDistribution },
    },
  );
}

export function getReviewsMock(productId: string, page: number, size: number): Review[] {
  const key = normalizeProductId(productId);
  const approved = reviewStore.filter(
    (review) => review.productId === key && review.status === "approved",
  );
  const start = (page - 1) * size;

  return approved.slice(start, start + size).map((review) => ({
    id: review.id,
    productId: review.productId,
    author: review.author,
    createdAt: review.createdAt,
    rating: review.rating,
    title: review.title,
    body: review.body,
    verified: review.verified,
    helpfulCount: review.helpfulCount,
    notHelpfulCount: review.notHelpfulCount,
  }));
}

export function getOwnReviewsMock(): OwnReviewDto[] {
  return [...ownReviewStore];
}

export function createReviewMock(input: CreateReviewInput): MockReviewRecord {
  const productId = normalizeProductId(input.productId);

  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    throw new MockHttpError(400, { detail: "Rating must be between 1 and 5" });
  }
  if (!PURCHASED_PRODUCT_IDS.has(productId)) {
    throw new MockHttpError(400, {
      detail: `Only customers who purchased product ${productId} may review it.`,
    });
  }
  if (reviewStore.some((review) =>
    review.customerId === input.customerId && review.productId === productId)) {
    throw new MockHttpError(409, { detail: `Customer already reviewed product ${productId}` });
  }

  const rating = input.rating as StarRating;
  const now = new Date().toISOString().slice(0, 10);
  const record: MockReviewRecord = {
    id: `review-mock-${nextReviewNumber++}`,
    productId,
    author: "Cliente verificado",
    createdAt: now,
    rating,
    title: input.title.trim(),
    body: input.body.trim(),
    verified: true,
    helpfulCount: 0,
    notHelpfulCount: 0,
    status: "approved",
    customerId: input.customerId,
    orderId: 1042,
  };

  reviewStore.unshift(record);
  adjustSummary(productId, rating, 1);
  ownReviewStore.unshift({
    id: record.id,
    productId: apiProductId(productId),
    title: record.title,
    status: "approved",
    createdAt: `${now}T12:00:00Z`,
  });

  return record;
}

export function markReviewHelpfulMock(reviewId: string, customerId: string): MockReviewRecord {
  const review = reviewStore.find((item) => item.id === reviewId);

  if (!review) {
    throw new MockHttpError(404, { detail: `Review with id ${reviewId} was not found` });
  }
  if (review.status !== "approved") {
    throw new MockHttpError(409, { detail: `Review ${reviewId} is not votable` });
  }
  if (review.customerId === customerId) {
    throw new MockHttpError(409, { detail: "Customers cannot vote on their own review" });
  }

  const voters = helpfulVoters.get(reviewId) ?? new Set<string>();
  if (voters.has(customerId)) {
    throw new MockHttpError(409, { detail: `Customer already voted on review ${reviewId}` });
  }

  voters.add(customerId);
  helpfulVoters.set(reviewId, voters);
  review.helpfulCount += 1;

  return review;
}

export function listReviewsForModerationMock(status?: string, productId?: string) {
  const key = productId ? normalizeProductId(productId) : undefined;

  return reviewStore
    .filter((review) => !status || review.status === status)
    .filter((review) => !key || review.productId === key)
    .map((review) => ({
      id: review.id,
      productId: apiProductId(review.productId),
      customerId: review.customerId,
      orderId: review.orderId,
      rating: review.rating,
      title: review.title,
      body: review.body,
      status: review.status,
      helpfulVotes: review.helpfulCount,
      moderationReason: review.moderationReason ?? null,
      createdAt: review.createdAt,
      updatedAt: review.createdAt,
    }));
}

export function moderateReviewMock(
  reviewId: string,
  status: string,
  reason: string | undefined,
): MockReviewRecord {
  const review = reviewStore.find((item) => item.id === reviewId);

  if (!review) {
    throw new MockHttpError(404, { detail: `Review with id ${reviewId} was not found` });
  }
  if (status !== "rejected" && status !== "approved") {
    throw new MockHttpError(400, { detail: "status must be approved or rejected" });
  }
  if (status === "rejected" && !reason?.trim()) {
    throw new MockHttpError(400, { detail: "A reason is required to reject a review" });
  }

  const from = review.status;
  const validTransition = (from === "pending" && (status === "approved" || status === "rejected"))
    || (from === "approved" && status === "rejected");
  if (!validTransition) {
    throw new MockHttpError(409, { detail: `Cannot change review from ${from} to ${status}` });
  }

  review.status = status;
  review.moderationReason = status === "rejected" ? reason?.trim() : undefined;
  review.verified = status === "approved";

  if (from === "approved" && status === "rejected") {
    adjustSummary(review.productId, review.rating, -1);
  } else if (from !== "approved" && status === "approved") {
    adjustSummary(review.productId, review.rating, 1);
  }

  ownReviewStore = ownReviewStore.map((own) =>
    own.id === reviewId ? { ...own, status } : own);

  return review;
}
