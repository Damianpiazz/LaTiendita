"use client";

import { useId } from "react";

import { AdminReviewStatusBadge } from "@/features/admin/components/admin-review-status-badge";
import type { AdminReview } from "@/features/admin/types";
import { formatReviewDate } from "@/features/review/helpers/format-review-date";

type AdminReviewDetailDialogProps = {
  review: AdminReview;
  busy?: boolean;
  error?: string | null;
  onClose: () => void;
  onPublish: () => void;
  onTakedown: () => void;
};

/**
 * Detail popup opened from `Ver`. It reads the full review and offers the
 * single action valid for its current state: publish when pending, take down
 * when published, nothing when already rejected.
 */
export function AdminReviewDetailDialog({
  review,
  busy = false,
  error,
  onClose,
  onPublish,
  onTakedown,
}: AdminReviewDetailDialogProps) {
  const titleId = useId();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden className="absolute inset-0 bg-wf-inverse/45" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[calc(100vh-2rem)] w-full max-w-[560px] flex-col overflow-hidden rounded-wf-md border border-wf-line bg-wf-surface"
      >
        <div className="min-h-0 flex-1 overflow-y-auto p-8">
          <div className="flex flex-col gap-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 flex-col gap-1">
                <h2 id={titleId} className="text-2xl font-bold text-wf-ink">
                  {review.title}
                </h2>
                <p className="text-sm text-wf-ink-muted">
                  {`#${review.productId} · ${formatReviewDate(review.createdAt)} · ${review.rating}★`}
                </p>
              </div>
              <AdminReviewStatusBadge status={review.status} />
            </div>

            <p className="whitespace-pre-line text-sm text-wf-ink-secondary">
              {review.body}
            </p>

            <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 rounded-wf-sm bg-wf-canvas p-4 text-sm">
              <dt className="text-wf-ink-muted">Cliente</dt>
              <dd className="truncate text-wf-ink">{review.customerId}</dd>
              {review.orderId ? (
                <>
                  <dt className="text-wf-ink-muted">Pedido</dt>
                  <dd className="text-wf-ink">{`#${review.orderId}`}</dd>
                </>
              ) : null}
              <dt className="text-wf-ink-muted">Votos útiles</dt>
              <dd className="text-wf-ink">{review.helpfulVotes}</dd>
            </dl>

            {review.status === "rejected" && review.moderationReason ? (
              <div className="flex flex-col gap-1 rounded-wf-sm border border-wf-line bg-wf-canvas p-4">
                <p className="text-xs font-bold uppercase text-wf-ink-muted">
                  Motivo de la baja
                </p>
                <p className="text-sm text-wf-ink-secondary">
                  {review.moderationReason}
                </p>
              </div>
            ) : null}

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
            onClick={onClose}
            className="flex h-10 items-center justify-center rounded-wf-sm border border-wf-line-strong bg-wf-surface px-4 text-sm font-medium text-wf-ink-secondary"
          >
            Cerrar
          </button>
          {review.status === "pending" ? (
            <button
              type="button"
              onClick={onPublish}
              disabled={busy}
              className="flex h-10 items-center justify-center rounded-wf-sm bg-wf-inverse px-4 text-sm font-medium text-wf-on-inverse disabled:cursor-not-allowed disabled:opacity-60"
            >
              Publicar reseña
            </button>
          ) : null}
          {review.status === "approved" ? (
            <button
              type="button"
              onClick={onTakedown}
              disabled={busy}
              className="flex h-10 items-center justify-center rounded-wf-sm bg-wf-inverse px-4 text-sm font-medium text-wf-on-inverse disabled:cursor-not-allowed disabled:opacity-60"
            >
              Dar de baja
            </button>
          ) : null}
        </footer>
      </div>
    </div>
  );
}
