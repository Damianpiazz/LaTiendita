import axios from "axios";

import { env } from "@/config/env";
import { mockAdapter } from "@/mocks";

/**
 * Shared axios instance.
 *
 * Services are written against the real API; the only thing mock mode swaps is
 * the transport adapter.
 */
/**
 * En el navegador `NEXT_PUBLIC_API_URL` apunta al dominio público (ngrok).
 * Dentro de una ruta BFF, en cambio, el gateway se alcanza directamente por
 * `API_BASE_URL`; usar el dominio público aquí haría que la propia ruta BFF se
 * llamara a sí misma en un bucle.
 */
const serverBaseUrl = process.env.API_BASE_URL?.trim();

export const httpClient = axios.create({
  baseURL:
    typeof window === "undefined" && serverBaseUrl ? serverBaseUrl : env.apiBaseUrl,
  headers: { Accept: "application/json" },
  ...(env.useMocks ? { adapter: mockAdapter } : {}),
});
