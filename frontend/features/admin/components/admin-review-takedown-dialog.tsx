"use client";

import { useId, useState } from "react";

import type { AdminReview } from "@/features/admin/types";

const MAX_REASON = 500;
const QUICK_REASONS = [
  "Spam",
  "Contenido ofensivo",
  "Lenguaje inapropiado",
  "Fuera de tema",
];

type AdminReviewTakedownDialogProps = {
  review: AdminReview;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
};

/**
 * Takedown confirmation. The reason is mandatory: the confirm button stays
 * disabled until the admin writes one, and the popup keeps the draft and the
 * server error if the write fails.
 */
export function AdminReviewTakedownDialog({
  review,
  busy = false,
  error,
  onCancel,
  onConfirm,
}: AdminReviewTakedownDialogProps) {
  const titleId = useId();
  const reasonId = `${titleId}-reason`;
  const [reason, setReason] = useState("");
  const canConfirm = reason.trim().length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden className="absolute inset-0 bg-wf-inverse/45" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[calc(100vh-2rem)] w-full max-w-[480px] flex-col overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface"
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-8">
          <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="text-2xl font-bold text-wf-ink">
                Dar de baja reseña
              </h2>
              <p className="text-sm text-wf-ink-muted">
                La reseña dejará de mostrarse en el producto y no sumará al
                promedio.
              </p>
            </div>

            <div className="flex flex-col gap-2 rounded-wf-sm bg-wf-canvas p-4">
              <p className="text-base font-medium text-wf-ink">{review.title}</p>
              <p className="text-sm text-wf-ink-secondary">{review.body}</p>
            </div>

            <div className="flex flex-col gap-2">
              <label
                htmlFor={reasonId}
                className="text-sm font-medium text-wf-ink-secondary"
              >
                Motivo
              </label>
              <textarea
                id={reasonId}
                value={reason}
                onChange={(event) =>
                  setReason(event.target.value.slice(0, MAX_REASON))
                }
                rows={4}
                placeholder="Explicá por qué se da de baja la reseña."
                className="w-full resize-none rounded-wf-sm border border-wf-line-strong bg-wf-surface px-3 py-2 text-sm text-wf-ink outline-none placeholder:text-wf-ink-placeholder focus:border-wf-inverse"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  {QUICK_REASONS.map((quick) => (
                    <button
                      key={quick}
                      type="button"
                      onClick={() => setReason(quick)}
                      className="flex h-8 items-center rounded-full border border-wf-line-strong bg-wf-surface px-3 text-xs text-wf-ink-secondary transition-colors hover:bg-wf-canvas"
                    >
                      {quick}
                    </button>
                  ))}
                </div>
                <span className="text-xs text-wf-ink-muted">
                  {`${reason.length}/${MAX_REASON}`}
                </span>
              </div>
            </div>

            {error ? (
              <p role="alert" className="text-sm text-wf-ink">
                {error}
              </p>
            ) : null}
          </div>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-wf-line px-8 py-4">
          <button
            type="button"
            onClick={onCancel}
            className="flex h-10 w-[120px] items-center justify-center rounded-wf-sm border border-wf-line-strong bg-wf-surface text-sm font-medium text-wf-ink-secondary"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={() => onConfirm(reason)}
            disabled={!canConfirm || busy}
            className="flex h-10 min-w-[160px] items-center justify-center rounded-wf-sm bg-wf-inverse px-4 text-sm font-medium text-wf-on-inverse disabled:cursor-not-allowed disabled:opacity-60"
          >
            Dar de baja
          </button>
        </footer>
      </div>
    </div>
  );
}
