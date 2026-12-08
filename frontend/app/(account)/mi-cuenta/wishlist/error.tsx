"use client";

import { useEffect } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";

/**
 * Route-level error state: a wishlist read that fails for a reason other than
 * a missing session must not look like an empty list. It offers a retry (reset)
 * that re-runs the server component.
 */
export default function WishlistError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <AccountPageShell
      title="Wishlist"
      description="Guardá productos, recibí alertas de precio y compartí listas."
      breadcrumbCurrent="Wishlist"
    >
      <section
        role="alert"
        className="flex flex-col items-center gap-4 rounded-wf-md border border-wf-line bg-wf-surface p-10 text-center"
      >
        <h2 className="text-base font-bold text-wf-ink">
          No pudimos cargar tu wishlist
        </h2>
        <p className="text-sm text-wf-ink-muted">
          Hubo un problema al conectarnos. Probá de nuevo en unos segundos.
        </p>
        <button
          type="button"
          onClick={reset}
          className="inline-flex h-10 items-center justify-center rounded-wf-sm bg-wf-inverse px-4 text-sm font-medium text-wf-on-inverse transition-colors hover:bg-wf-ink"
        >
          Reintentar
        </button>
      </section>
    </AccountPageShell>
  );
}
