import { env } from "@/config/env";

/**
 * Turns an image reference from the catalog API into a URL the browser loads.
 *
 * The API stores gateway-relative paths (`/api/products/images/<key>`) so the
 * same value works in local and production, but the page runs on the app's own
 * origin (Next.js) and not behind the gateway — a bare `/api/...` would be
 * requested from the frontend server and 404. Relative gateway paths therefore
 * get the gateway origin prefixed; absolute URLs pass through untouched.
 */
export function resolveImageUrl(src?: string | null): string | null {
  const value = src?.trim();
  if (!value) {
    return null;
  }

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  if (value.startsWith("/")) {
    return `${env.apiBaseUrl.replace(/\/+$/, "")}${value}`;
  }

  return value;
}
