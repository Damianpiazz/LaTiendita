import { MockHttpError, type MockRoute } from "./adapter";
import {
  adminCategories,
  adminNavigation,
  adminOrders,
  adminProducts,
  adminSummary,
} from "./data/admin";
import { categories } from "./data/categories";
import { customerApi, customerOrdersApi, customerProfile } from "./data/customer";
import {
  addWishlistMock,
  listWishlistMock,
  removeWishlistMock,
} from "./data/wishlist";
import { productDetails } from "./data/product-details";
import { products } from "./data/products";
import {
  createReviewMock,
  getOwnReviewsMock,
  getReviewSummaryMock,
  getReviewsMock,
  listReviewsForModerationMock,
  markReviewHelpfulMock,
  moderateReviewMock,
} from "./data/reviews";
import { shippingMethods } from "./data/shipping";
import { mockAuth } from "./data/auth";

function readFeatured(searchParams: URLSearchParams): boolean | undefined {
  const value = searchParams.get("featured");

  if (value === null) {
    return undefined;
  }

  return ["1", "true", "yes", "on"].includes(value.trim().toLowerCase());
}

function readPositiveInt(searchParams: URLSearchParams, key: string, fallback: number): number {
  const value = Number(searchParams.get(key));

  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function readBody<T>(data: unknown): T {
  return typeof data === "string" ? (JSON.parse(data) as T) : (data as T);
}

type CategoryUpdate = {
  categoryId?: string;
  id?: string;
  featured?: boolean;
};

function currentMockUserId(headers: Record<string, string>): string {
  return (
    headers["x-user-id"]
    ?? mockAuth.session().user?.id
    ?? "mock-user-1"
  );
}

function requireMockAdmin(headers: Record<string, string>): void {
  const roles = headers["x-user-roles"] ?? mockAuth.session().user?.roles.join(",") ?? "";

  if (!roles.split(",").map((role) => role.trim()).includes("admin")) {
    throw new MockHttpError(403, { detail: "Admin role required" });
  }
}

/**
 * Mock of the catalog, review and admin APIs.
 *
 * Paths and query params match the contract the backend will expose, so the
 * services do not change when `NEXT_PUBLIC_USE_MOCKS` is turned off.
 */
export const mockRoutes: MockRoute[] = [
  {
    method: "POST",
    path: "/api/auth/login",
    handler: () => ({ user: mockAuth.login() }),
  },
  {
    method: "POST",
    path: "/api/auth/signup",
    handler: () => ({ user: mockAuth.login() }),
  },
  {
    method: "POST",
    path: "/api/auth/forgot-password",
    handler: () => ({
      message:
        "If an account exists for this email, a password reset link has been sent. Please check your inbox.",
    }),
  },
  {
    method: "POST",
    path: "/api/auth/skip-mfa",
    handler: () => ({ user: mockAuth.login() }),
  },
  {
    method: "POST",
    path: "/api/auth/logout",
    handler: () => mockAuth.logout(),
  },
  {
    method: "GET",
    path: "/api/auth/session",
    handler: () => mockAuth.session(),
  },
  {
    method: "GET",
    path: "/admin/summary",
    handler: () => adminSummary,
  },
  {
    method: "GET",
    path: "/admin/navigation",
    handler: () => adminNavigation,
  },
  {
    method: "GET",
    path: "/admin/categories",
    handler: () => adminCategories,
  },
  {
    method: "GET",
    path: "/admin/products",
    handler: () => adminProducts,
  },
  {
    method: "GET",
    path: "/admin/orders",
    handler: () => adminOrders,
  },
  {
    method: "GET",
    path: "/customer/profile",
    handler: () => customerProfile,
  },
  {
    method: "GET",
    path: "/api/customers/me",
    handler: () => customerApi,
  },
  {
    method: "GET",
    path: "/api/customers/me/wishlist",
    handler: ({ headers }) => listWishlistMock(currentMockUserId(headers)),
  },
  {
    method: "POST",
    path: "/api/customers/me/wishlist",
    status: 201,
    handler: ({ data, headers }) => {
      const body = readBody<{ productId?: number | string }>(data);
      const productId = Number(body?.productId);

      if (!Number.isInteger(productId) || productId <= 0) {
        throw new MockHttpError(400, { title: "Bad Request" });
      }

      return addWishlistMock(currentMockUserId(headers), productId);
    },
  },
  {
    method: "DELETE",
    path: "/api/customers/me/wishlist/:productId",
    status: 204,
    handler: ({ params, headers }) => {
      const productId = Number(params.productId);

      if (!Number.isInteger(productId) || productId <= 0) {
        throw new MockHttpError(400, { title: "Bad Request" });
      }

      return removeWishlistMock(currentMockUserId(headers), productId);
    },
  },
  {
    method: "GET",
    path: "/api/orders",
    handler: () => customerOrdersApi,
  },
  {
    method: "GET",
    path: "/api/orders/:id",
    handler: ({ params }) => {
      const order = customerOrdersApi.content.find(
        (item) => String(item.id) === String(params.id),
      );

      return order
        ? {
            ...order,
            items: [
              {
                productId: 7,
                productTitle: "Auriculares inalámbricos",
                sku: "AUD-007",
                quantity: 1,
                unitPrice: order.total,
                subtotal: order.total,
              },
            ],
          }
        : null;
    },
  },
  {
    method: "GET",
    path: "/api/reviews/me",
    handler: () => getOwnReviewsMock(),
  },
  {
    method: "POST",
    path: "/api/reviews",
    status: 201,
    handler: ({ data, headers }) => {
      const body = readBody<{
        productId?: string | number;
        rating?: number;
        title?: string;
        body?: string;
      }>(data);

      return createReviewMock({
        productId: body.productId ?? "",
        rating: Number(body.rating),
        title: body.title ?? "",
        body: body.body ?? "",
        customerId: currentMockUserId(headers),
      });
    },
  },
  {
    method: "POST",
    path: "/api/reviews/:reviewId/helpful",
    handler: ({ params, headers }) =>
      markReviewHelpfulMock(params.reviewId, currentMockUserId(headers)),
  },
  {
    method: "GET",
    path: "/api/admin/reviews",
    handler: ({ searchParams, headers }) => {
      requireMockAdmin(headers);

      const all = listReviewsForModerationMock(
        searchParams.get("status") ?? undefined,
        searchParams.get("productId") ?? undefined,
      );
      const [field, direction] = (
        searchParams.get("sort") ?? "createdAt,desc"
      ).split(",");
      const sign = direction === "asc" ? 1 : -1;
      const sorted = [...all].sort((a, b) => {
        if (field === "rating") {
          return (a.rating - b.rating) * sign;
        }

        const left = field === "updatedAt" ? a.updatedAt : a.createdAt;
        const right = field === "updatedAt" ? b.updatedAt : b.createdAt;

        return left.localeCompare(right) * sign;
      });
      const rawPage = Number(searchParams.get("page"));
      const page = Number.isInteger(rawPage) && rawPage >= 0 ? rawPage : 0;
      const size = readPositiveInt(searchParams, "size", 20);
      const start = page * size;

      return {
        content: sorted.slice(start, start + size),
        number: page,
        size,
        totalElements: sorted.length,
      };
    },
  },
  {
    method: "PATCH",
    path: "/api/admin/reviews/:reviewId/status",
    handler: ({ params, data, headers }) => {
      requireMockAdmin(headers);
      const body = readBody<{ status?: string; reason?: string }>(data);

      return moderateReviewMock(params.reviewId, body.status ?? "", body.reason);
    },
  },
  {
    method: "GET",
    path: "/api/categories",
    handler: ({ searchParams }) => {
      const featured = readFeatured(searchParams);

      return featured === undefined
        ? categories
        : categories.filter((category) => category.featured === featured);
    },
  },
  {
    method: "PUT",
    path: "/api/categories",
    handler: ({ data }) => {
      const update = readBody<CategoryUpdate>(data);
      const id = String(update.categoryId ?? update.id ?? "");
      const featured = Boolean(update.featured);
      const catalog = categories.find((category) => category.id === id || category.slug === id);
      const admin = adminCategories.items.find((category) => category.id === id || category.slug === id);

      if (catalog) {
        catalog.featured = featured;
      }

      if (admin) {
        admin.featured = featured;
      }

      return { ...update, featured };
    },
  },
  {
    method: "GET",
    path: "/api/categories/:slug",
    handler: ({ params }) =>
      categories.find((category) => category.slug === params.slug),
  },
  {
    method: "GET",
    path: "/api/products",
    handler: ({ searchParams }) => {
      const featured = readFeatured(searchParams);
      const categoryId = searchParams.get("categoryId");
      const subcategory = searchParams.get("subcategory");

      return products.filter(
        (product) =>
          (featured === undefined || product.featured === featured) &&
          (categoryId === null || product.categoryId === categoryId) &&
          (subcategory === null || product.subcategory === subcategory),
      );
    },
  },
  {
    method: "GET",
    path: "/api/products/:slug",
    handler: ({ params }) =>
      productDetails.find((product) => product.slug === params.slug),
  },
  {
    method: "GET",
    path: "/shipping/methods",
    handler: () => shippingMethods,
  },
  {
    method: "GET",
    path: "/reviews/summary",
    handler: ({ searchParams }) => {
      const productId = searchParams.get("productId") ?? "";

      return getReviewSummaryMock(productId);
    },
  },
  {
    method: "GET",
    path: "/reviews",
    handler: ({ searchParams }) => {
      const productId = searchParams.get("productId") ?? "";
      const page = readPositiveInt(searchParams, "page", 1);
      const size = readPositiveInt(searchParams, "size", 10);
      const summary = getReviewSummaryMock(productId);

      return {
        items: getReviewsMock(productId, page, size),
        page,
        size,
        total: summary.count,
      };
    },
  },
];
