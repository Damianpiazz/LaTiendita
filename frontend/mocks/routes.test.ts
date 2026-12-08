import { AxiosError, type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { beforeEach, describe, expect, it } from "vitest";

import { resetReviewsMock } from "./data/reviews";
import { resetWishlistMock } from "./data/wishlist";
import { createMockAdapter } from "./adapter";
import { mockRoutes } from "./routes";

const adapter = createMockAdapter(mockRoutes);

type CallResult = AxiosResponse | AxiosError;

async function call(
  method: string,
  url: string,
  data?: unknown,
  params?: Record<string, string | number>,
  headers?: Record<string, string>,
): Promise<CallResult> {
  const config = {
    method,
    url,
    data,
    params,
    headers,
    baseURL: "http://mock.local",
  } as InternalAxiosRequestConfig;

  try {
    return await adapter(config);
  } catch (error) {
    return error as AxiosError;
  }
}

function createdReview(data: unknown): string {
  const response = data as { id?: string };
  expect(response.id).toBeTruthy();
  return response.id ?? "";
}

async function createPurchasedReview(overrides: Record<string, unknown> = {}) {
  const response = await call("POST", "/api/reviews", {
    productId: "auriculares-inalambricos",
    rating: 5,
    title: "Excelente",
    body: "Muy bueno",
    ...overrides,
  });

  expect(response).not.toBeInstanceOf(AxiosError);
  return response as AxiosResponse;
}

describe("mock review routes", () => {
  beforeEach(() => {
    resetReviewsMock();
  });

  it("creates an approved review and exposes it in the product list, summary and account", async () => {
    const created = await createPurchasedReview();
    const id = createdReview(created.data);

    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({
      id,
      productId: "auriculares-inalambricos",
      status: "approved",
      rating: 5,
    });

    const list = await call("GET", "/reviews", undefined, {
      productId: "auriculares-inalambricos",
      page: 1,
      size: 10,
    });
    expect((list as AxiosResponse).data.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ id })]),
    );

    const summary = await call("GET", "/reviews/summary", undefined, {
      productId: "auriculares-inalambricos",
    });
    expect((summary as AxiosResponse).data.count).toBe(125);

    const mine = await call("GET", "/api/reviews/me");
    expect((mine as AxiosResponse).data).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, status: "approved" })]),
    );
  });

  it("rejects invalid ratings, unpurchased products and duplicates", async () => {
    const invalidRating = await call("POST", "/api/reviews", {
      productId: "auriculares-inalambricos",
      rating: 6,
      title: "Excelente",
      body: "Muy bueno",
    });
    expect((invalidRating as AxiosError).response?.status).toBe(400);

    const notPurchased = await call("POST", "/api/reviews", {
      productId: "lampara-de-mesa",
      rating: 5,
      title: "Excelente",
      body: "Muy bueno",
    });
    expect((notPurchased as AxiosError).response?.status).toBe(400);

    await createPurchasedReview();
    const duplicate = await call("POST", "/api/reviews", {
      productId: "auriculares-inalambricos",
      rating: 5,
      title: "Excelente",
      body: "Muy bueno",
    });
    expect((duplicate as AxiosError).response?.status).toBe(409);
  });

  it("allows one helpful vote per customer and rejects self votes", async () => {
    const created = await createPurchasedReview();
    const id = createdReview(created.data);

    const vote = await call("POST", `/api/reviews/${id}/helpful`, {}, undefined, {
      "X-User-Id": "voter-1",
    });
    expect((vote as AxiosResponse).data.helpfulCount).toBe(1);

    const duplicate = await call("POST", `/api/reviews/${id}/helpful`, {}, undefined, {
      "X-User-Id": "voter-1",
    });
    expect((duplicate as AxiosError).response?.status).toBe(409);

    const selfVote = await call("POST", `/api/reviews/${id}/helpful`, {}, undefined, {
      "X-User-Id": "mock-user-1",
    });
    expect((selfVote as AxiosError).response?.status).toBe(409);
  });

  it("lets an admin take down a published review and restore the summary", async () => {
    const created = await createPurchasedReview();
    const id = createdReview(created.data);
    const adminHeaders = { "X-User-Roles": "admin" };

    const queue = await call("GET", "/api/admin/reviews", undefined, { status: "approved" }, adminHeaders);
    expect((queue as AxiosResponse).data.content).toEqual(
      expect.arrayContaining([expect.objectContaining({ id, status: "approved" })]),
    );

    const missingReason = await call(
      "PATCH",
      `/api/admin/reviews/${id}/status`,
      { status: "rejected" },
      undefined,
      adminHeaders,
    );
    expect((missingReason as AxiosError).response?.status).toBe(400);

    const takenDown = await call(
      "PATCH",
      `/api/admin/reviews/${id}/status`,
      { status: "rejected", reason: "spam" },
      undefined,
      adminHeaders,
    );
    expect((takenDown as AxiosResponse).data).toMatchObject({
      id,
      status: "rejected",
      moderationReason: "spam",
    });

    const publicList = await call("GET", "/reviews", undefined, {
      productId: "auriculares-inalambricos",
      page: 1,
      size: 10,
    });
    expect((publicList as AxiosResponse).data.items).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ id })]),
    );

    const summary = await call("GET", "/reviews/summary", undefined, {
      productId: "auriculares-inalambricos",
    });
    expect((summary as AxiosResponse).data.count).toBe(124);
  });
});

describe("mock wishlist routes", () => {
  beforeEach(() => {
    resetWishlistMock();
  });

  it("lists the seeded rows in backend order and keeps users apart", async () => {
    const seeded = (await call(
      "GET",
      "/api/customers/me/wishlist",
      undefined,
      undefined,
      { "x-user-id": "mock-user-1" },
    )) as AxiosResponse;

    expect(seeded.status).toBe(200);
    expect(seeded.data.items.map((item: { productId: number }) => item.productId)).toEqual([
      7, 5, 10,
    ]);

    const other = (await call(
      "GET",
      "/api/customers/me/wishlist",
      undefined,
      undefined,
      { "x-user-id": "user-b" },
    )) as AxiosResponse;

    expect(other.data.items).toEqual([]);
  });

  it("creates idempotently, isolates the row per user and re-reads it", async () => {
    const created = (await call(
      "POST",
      "/api/customers/me/wishlist",
      { productId: 7 },
      undefined,
      { "x-user-id": "user-b" },
    )) as AxiosResponse;

    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({
      productId: 7,
      name: "Auriculares inalámbricos",
      availability: "AVAILABLE",
    });

    const duplicated = (await call(
      "POST",
      "/api/customers/me/wishlist",
      { productId: 7 },
      undefined,
      { "x-user-id": "user-b" },
    )) as AxiosResponse;

    expect(duplicated.data.addedAt).toBe(created.data.addedAt);

    const own = (await call(
      "GET",
      "/api/customers/me/wishlist",
      undefined,
      undefined,
      { "x-user-id": "user-b" },
    )) as AxiosResponse;
    expect(own.data.items).toHaveLength(1);

    const untouched = (await call(
      "GET",
      "/api/customers/me/wishlist",
      undefined,
      undefined,
      { "x-user-id": "mock-user-1" },
    )) as AxiosResponse;
    expect(untouched.data.items).toHaveLength(3);
  });

  it("deletes idempotently with 204 and keeps the other users intact", async () => {
    const removed = (await call(
      "DELETE",
      "/api/customers/me/wishlist/7",
      undefined,
      undefined,
      { "x-user-id": "mock-user-1" },
    )) as AxiosResponse;

    expect(removed.status).toBe(204);

    const again = (await call(
      "DELETE",
      "/api/customers/me/wishlist/7",
      undefined,
      undefined,
      { "x-user-id": "mock-user-1" },
    )) as AxiosResponse;
    expect(again.status).toBe(204);

    const own = (await call(
      "GET",
      "/api/customers/me/wishlist",
      undefined,
      undefined,
      { "x-user-id": "mock-user-1" },
    )) as AxiosResponse;
    expect(own.data.items).toHaveLength(2);
  });

  it("rejects invalid ids and unknown products like the backend", async () => {
    const invalidBody = await call(
      "POST",
      "/api/customers/me/wishlist",
      {},
      undefined,
      { "x-user-id": "mock-user-1" },
    );
    expect((invalidBody as AxiosError).response?.status).toBe(400);

    const unknown = await call(
      "POST",
      "/api/customers/me/wishlist",
      { productId: 999 },
      undefined,
      { "x-user-id": "mock-user-1" },
    );
    expect((unknown as AxiosError).response?.status).toBe(404);

    const invalidPath = await call(
      "DELETE",
      "/api/customers/me/wishlist/abc",
      undefined,
      undefined,
      { "x-user-id": "mock-user-1" },
    );
    expect((invalidPath as AxiosError).response?.status).toBe(400);
  });
});
