import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // Next.js 16 bloquea los recursos de dev (incluidos los chunks de React)
  // cuando el host no es `localhost`. Sin esto el HTML se sirve pero la app
  // nunca hidrata y ningún botón responde, tanto por 127.0.0.1 como por el
  // túnel público de ngrok.
  allowedDevOrigins: ["127.0.0.1", "distract-amaze-exile.ngrok-free.dev"],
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
