import {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";

export type MockRouteContext = {
  searchParams: URLSearchParams;
  /** Dynamic segments captured from the route pattern, e.g. `{ slug: "..." }`. */
  params: Record<string, string>;
  /** Serialized request body, so mutation routes can answer like the API. */
  data: unknown;
  /** Lowercased request headers, mirroring gateway propagation in mock mode. */
  headers: Record<string, string>;
};

export type MockRoute = {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Static path or a pattern with `:param` segments, e.g. `/products/:slug`. */
  path: string;
  /** Successful response status; defaults to 200. */
  status?: number;
  handler: (context: MockRouteContext) => unknown;
};

/** Thrown by mock handlers to reproduce a real HTTP error response. */
export class MockHttpError extends Error {
  constructor(
    readonly status: number,
    readonly payload: unknown,
  ) {
    super(`Mock HTTP ${status}`);
  }
}

function resolveBaseUrl(baseUrl: string | undefined): string {
  return baseUrl && /^https?:\/\//.test(baseUrl) ? baseUrl : "http://mock.local";
}

/** Matches a pattern like `/products/:slug` against a pathname, capturing its params. */
function matchPath(pattern: string, pathname: string): Record<string, string> | null {
  const patternSegments = pattern.split("/").filter(Boolean);
  const pathSegments = pathname.split("/").filter(Boolean);

  if (patternSegments.length !== pathSegments.length) {
    return null;
  }

  const params: Record<string, string> = {};

  for (const [index, segment] of patternSegments.entries()) {
    const pathSegment = pathSegments[index];
    const capture = /^:(.+)$/.exec(segment);

    if (capture) {
      params[capture[1]] = decodeURIComponent(pathSegment);
      continue;
    }

    if (segment !== pathSegment) {
      return null;
    }
  }

  return params;
}

function statusText(status: number): string {
  if (status === 200) return "OK";
  if (status === 201) return "Created";
  if (status === 204) return "No Content";
  if (status === 400) return "Bad Request";
  if (status === 401) return "Unauthorized";
  if (status === 403) return "Forbidden";
  if (status === 404) return "Not Found";
  if (status === 409) return "Conflict";
  if (status === 503) return "Service Unavailable";
  return "Error";
}

function buildResponse<T>(
  config: InternalAxiosRequestConfig,
  data: T,
  status: number,
): AxiosResponse<T> {
  return {
    data,
    status,
    statusText: statusText(status),
    headers: {},
    config,
    request: {},
  };
}

function readHeaders(
  headers: InternalAxiosRequestConfig["headers"] | undefined,
): Record<string, string> {
  if (!headers) return {};

  const raw = typeof (headers as { toJSON?: () => object }).toJSON === "function"
    ? (headers as { toJSON: () => Record<string, unknown> }).toJSON()
    : (headers as Record<string, unknown>);

  return Object.fromEntries(
    Object.entries(raw).map(([key, value]) => [
      key.toLowerCase(),
      Array.isArray(value) ? value.join(",") : String(value ?? ""),
    ]),
  );
}

/**
 * Axios adapter backed by an in-memory route table.
 *
 * It keeps the service layer written against the real API contract: turning
 * `NEXT_PUBLIC_USE_MOCKS` off only swaps the adapter for the network one.
 * Patterns may carry `:param` segments so detail routes mirror REST paths.
 */
export function createMockAdapter(routes: MockRoute[]): AxiosAdapter {
  return async (config) => {
    const url = new URL(config.url ?? "/", resolveBaseUrl(config.baseURL));
    const searchParams = new URLSearchParams(url.search);

    for (const [key, value] of Object.entries(config.params ?? {})) {
      if (value !== undefined && value !== null) {
        searchParams.set(key, String(value));
      }
    }

    const method = (config.method ?? "get").toUpperCase();

    for (const candidate of routes) {
      if (candidate.method !== method) {
        continue;
      }

      const params = matchPath(candidate.path, url.pathname);

      if (!params) {
        continue;
      }

      let data: unknown;

      try {
        data = candidate.handler({
          searchParams,
          params,
          data: config.data,
          headers: readHeaders(config.headers),
        });
      } catch (error) {
        if (error instanceof MockHttpError) {
          throw new AxiosError(
            `Mock HTTP ${error.status}: ${method} ${url.pathname}`,
            AxiosError.ERR_BAD_REQUEST,
            config,
            {},
            buildResponse(config, error.payload, error.status),
          );
        }
        throw error;
      }

      if (data === undefined) {
        throw new AxiosError(
          `Mock resource not found: ${method} ${url.pathname}`,
          AxiosError.ERR_BAD_REQUEST,
          config,
          {},
          buildResponse(config, { message: "Mock resource not found" }, 404),
        );
      }

      return buildResponse(config, data, candidate.status ?? 200);
    }

    throw new AxiosError(
      `Mock route not found: ${method} ${url.pathname}`,
      AxiosError.ERR_BAD_REQUEST,
      config,
      {},
      buildResponse(config, { message: "Mock route not found" }, 404),
    );
  };
}
