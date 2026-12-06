import { env } from "@/config/env";

/**
 * Turns an image reference from the catalog API into a URL the browser loads.
 *
 * The API stores gateway-relative paths (`/api/products/images/<key>`,
 * `/api/categories/images/<key>`).
 *
 * - Browsing locally (localhost): prefix the gateway origin (Next :3000 and
 *   gateway :8081 are different origins).
 * - Browsing via ngrok/public domain: keep the path relative so it uses the
 *   current origin (ngrok forwards /api to the gateway). This also avoids
 *   mixed-content (https page -> http://localhost:8081).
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
    const apiIsLocal = /localhost|127\.0\.0\.1/.test(env.apiBaseUrl);

    if (typeof window !== "undefined") {
      const pageIsLocal =
        window.location.hostname === "localhost" ||
        window.location.hostname === "127.0.0.1";
      // Local dev: browser is on localhost but gateway is on another port.
      if (pageIsLocal && apiIsLocal) {
        return `${env.apiBaseUrl.replace(/\/+$/, "")}${value}`;
      }
      // Public/ngrok (or any non-local page): keep same-origin relative path.
      return value;
    }

    // SSR: use relative path. On ngrok this is correct (same origin).
    // On local dev, Next rewrite (next.config.ts) proxies /api/*images* to gateway.
    return value;
  }

  return value;
}
