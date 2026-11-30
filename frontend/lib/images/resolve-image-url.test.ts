import { describe, expect, it } from "vitest";

import { env } from "@/config/env";

import { resolveImageUrl } from "./resolve-image-url";

describe("resolveImageUrl", () => {
  it("prefixes gateway-relative paths with the gateway origin", () => {
    expect(resolveImageUrl("/api/products/images/productos/seed/seed-0.png")).toBe(
      `${env.apiBaseUrl}/api/products/images/productos/seed/seed-0.png`,
    );
  });

  it("tolerates a trailing slash on the configured origin", () => {
    expect(resolveImageUrl("/i.png")).not.toContain(`${env.apiBaseUrl}//`);
  });

  it("keeps absolute http(s) references untouched", () => {
    expect(resolveImageUrl("https://cdn.example/foto.png")).toBe(
      "https://cdn.example/foto.png",
    );
    expect(resolveImageUrl("http://localhost:10000/devstoreaccount1/x.png")).toBe(
      "http://localhost:10000/devstoreaccount1/x.png",
    );
  });

  it("returns null for missing or blank references", () => {
    expect(resolveImageUrl(null)).toBeNull();
    expect(resolveImageUrl(undefined)).toBeNull();
    expect(resolveImageUrl("   ")).toBeNull();
  });
});
