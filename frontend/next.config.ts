import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Next.js 16 bloquea los recursos de dev (incluidos los chunks de React)
  // cuando el host no es localhost. Sin esto el HTML se sirve pero la app
  // nunca hidrata y ningún botón responde, tanto por 127.0.0.1 como por el
  // túnel público de ngrok.
  allowedDevOrigins: ["127.0.0.1", "distract-amaze-exile.ngrok-free.dev"],
  // Proxy gateway-served images through Next so relative /api/*/images/* URLs
  // work in local dev (Next :3000, gateway :8081) and also on ngrok/same-origin.
  async rewrites() {
    const gateway = (
      process.env.API_BASE_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      "http://localhost:8081"
    ).replace(/\/+$/, "");
    return [
      {
        source: "/api/products/images/:path*",
        destination: `${gateway}/api/products/images/:path*`,
      },
      {
        source: "/api/categories/images/:path*",
        destination: `${gateway}/api/categories/images/:path*`,
      },
    ];
  },
  experimental: {
    agentFeedback: true,
    // El formulario de productos sube imágenes por Server Action; el default
    // de 1 MB rechazaba cualquier archivo real antes de llegar al gateway.
    serverActions: {
      bodySizeLimit: "8mb",
    },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

