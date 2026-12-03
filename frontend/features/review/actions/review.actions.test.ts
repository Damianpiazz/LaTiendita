import type { AxiosResponse } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { revalidatePath, redirect } = vi.hoisted(() => ({
  revalidatePath: vi.fn(),
  redirect: vi.fn(),
}));

vi.mock("next/cache", () => ({ cacheLife: vi.fn(), revalidatePath }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "lt_access_token" ? { value: "customer-token" } : undefined,
  }),
}));

import { httpClient } from "@/lib/http/client";

import { createReview } from "./review.actions";

function response<T>(data: T): AxiosResponse<T> {
  return {
    data,
    status: 201,
    statusText: "Created",
    headers: {},
    config: { headers: {} },
    request: {},
  } as AxiosResponse<T>;
}

function reviewForm(): FormData {
  const form = new FormData();
  form.set("productId", "42");
  form.set("slug", "auriculares-inalambricos");
  form.set("rating", "5");
  form.set("title", "Excelente");
  form.set("body", "Muy bueno");
  return form;
}

describe("createReview action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("publishes the review immediately and revalidates the product and account pages", async () => {
    const post = vi
      .spyOn(httpClient, "post")
      .mockResolvedValueOnce(response({ id: "review-1", status: "approved" }) as never);

    const state = await createReview({ ok: false }, reviewForm());

    expect(post).toHaveBeenCalledWith(
      "/api/reviews",
      { productId: 42, rating: 5, title: "Excelente", body: "Muy bueno" },
      { headers: { Authorization: "Bearer customer-token" } },
    );
    expect(revalidatePath).toHaveBeenCalledWith("/productos/auriculares-inalambricos");
    expect(revalidatePath).toHaveBeenCalledWith("/mi-cuenta");
    expect(state).toEqual({ ok: true, message: "Reseña publicada." });
    expect(redirect).not.toHaveBeenCalled();
  });

  it("keeps slug product ids intact for the mock API", async () => {
    const form = reviewForm();
    form.set("productId", "auriculares-inalambricos");
    const post = vi
      .spyOn(httpClient, "post")
      .mockResolvedValueOnce(response({ id: "review-mock-1", status: "approved" }) as never);

    await createReview({ ok: false }, form);

    expect(post).toHaveBeenCalledWith(
      "/api/reviews",
      {
        productId: "auriculares-inalambricos",
        rating: 5,
        title: "Excelente",
        body: "Muy bueno",
      },
      { headers: { Authorization: "Bearer customer-token" } },
    );
  });

  it("keeps the duplicate review error unchanged", async () => {
    vi.spyOn(httpClient, "post").mockRejectedValueOnce({ response: { status: 409 } });

    const state = await createReview({ ok: false }, reviewForm());

    expect(state).toEqual({
      ok: false,
      message: "Ya publicaste una reseña para este producto.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
