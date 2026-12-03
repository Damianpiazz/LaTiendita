import type { AxiosResponse } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidatePath } = vi.hoisted(() => ({ revalidatePath: vi.fn() }));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "lt_access_token" ? { value: "admin-token" } : undefined,
  }),
}));

import { httpClient } from "@/lib/http/client";

import { listAdminReviews, moderateAdminReview } from "./review-actions";

function response<T>(data: T): AxiosResponse<T> {
  return {
    data,
    status: 200,
    statusText: "OK",
    headers: {},
    config: { headers: {} },
    request: {},
  } as AxiosResponse<T>;
}

const reviewDto = {
  id: "review-1",
  productId: 7,
  customerId: "customer-1",
  orderId: 1042,
  rating: 5,
  title: "Excelente sonido",
  body: "La batería dura todo el día.",
  status: "approved",
  helpfulVotes: 3,
  moderationReason: null,
  createdAt: "2026-11-18T13:43:52Z",
  updatedAt: "2026-11-18T13:43:52Z",
};

function countFor(status: string): number {
  if (status === "approved") return 4;
  if (status === "rejected") return 3;
  return 2;
}

describe("admin review actions", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    revalidatePath.mockClear();
  });

  it("lists the filtered page and builds the tab counters", async () => {
    const get = vi.spyOn(httpClient, "get").mockImplementation(async (url, config) => {
      const params = (config?.params ?? {}) as Record<string, unknown>;

      if (params.size === 1) {
        return response({
          content: [],
          number: 0,
          size: 1,
          totalElements: countFor(String(params.status)),
        }) as never;
      }

      return response({
        content: [reviewDto],
        number: 1,
        size: 8,
        totalElements: 5,
      }) as never;
    });

    const reviews = await listAdminReviews({
      page: 2,
      size: 8,
      status: "approved",
      sort: "createdAt,desc",
    });

    expect(get).toHaveBeenCalledWith("/api/admin/reviews", {
      params: {
        page: 1,
        size: 8,
        sort: "createdAt,desc",
        status: "approved",
      },
      headers: { Authorization: "Bearer admin-token" },
    });
    expect(reviews.items[0]).toMatchObject({
      id: "review-1",
      productId: "7",
      customerId: "customer-1",
      rating: 5,
      status: "approved",
      moderationReason: null,
    });
    expect(reviews.total).toBe(5);
    expect(reviews.counts).toEqual({
      all: 9,
      approved: 4,
      rejected: 3,
      pending: 2,
    });
  });

  it("omits the status filter when every review is requested", async () => {
    const get = vi.spyOn(httpClient, "get").mockResolvedValue(
      response({ content: [], number: 0, size: 8, totalElements: 0 }) as never,
    );

    await listAdminReviews({ page: 1, size: 8, status: "todos" });

    expect(get).toHaveBeenCalledWith(
      "/api/admin/reviews",
      expect.objectContaining({
        params: expect.not.objectContaining({ status: expect.anything() }),
      }),
    );
  });

  it("takes down an approved review with its mandatory reason and revalidates", async () => {
    const patch = vi.spyOn(httpClient, "patch").mockResolvedValueOnce(
      response({
        ...reviewDto,
        status: "rejected",
        moderationReason: "spam",
      }) as never,
    );

    const result = await moderateAdminReview("review-1", "rejected", "  spam  ");

    expect(patch).toHaveBeenCalledWith(
      "/api/admin/reviews/review-1/status",
      { status: "rejected", reason: "spam" },
      { headers: { Authorization: "Bearer admin-token" } },
    );
    expect(result).toMatchObject({
      ok: true,
      review: { id: "review-1", status: "rejected", moderationReason: "spam" },
    });
    expect(revalidatePath).toHaveBeenCalledWith("/admin/resenas");
    expect(revalidatePath).toHaveBeenCalledWith("/productos", "layout");
    expect(revalidatePath).toHaveBeenCalledWith("/mi-cuenta");
  });

  it("publishes a pending review without sending a reason", async () => {
    const patch = vi.spyOn(httpClient, "patch").mockResolvedValueOnce(
      response({ ...reviewDto, status: "approved" }) as never,
    );

    await moderateAdminReview("review-1", "approved");

    expect(patch).toHaveBeenCalledWith(
      "/api/admin/reviews/review-1/status",
      { status: "approved" },
      { headers: { Authorization: "Bearer admin-token" } },
    );
    expect(revalidatePath).toHaveBeenCalledWith("/admin/resenas");
  });

  it("asks for a reason instead of exposing the backend 400", async () => {
    const patch = vi.spyOn(httpClient, "patch").mockRejectedValueOnce(
      Object.assign(new Error("Bad Request"), {
        isAxiosError: true,
        response: {
          status: 400,
          data: { detail: "A reason is required to reject a review" },
        },
      }) as never,
    );

    const result = await moderateAdminReview("review-1", "rejected", "");

    expect(result).toEqual({
      ok: false,
      error: "Ingresá un motivo para dar de baja la reseña.",
    });
    expect(patch).toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("reports a stale review on a 409 and keeps the screen untouched", async () => {
    vi.spyOn(httpClient, "patch").mockRejectedValueOnce(
      Object.assign(new Error("Conflict"), {
        isAxiosError: true,
        response: { status: 409, data: { detail: "Invalid transition" } },
      }) as never,
    );

    const result = await moderateAdminReview("review-1", "rejected", "spam");

    expect(result).toEqual({
      ok: false,
      error: "La reseña cambió de estado. Actualizá la lista e intentá de nuevo.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
