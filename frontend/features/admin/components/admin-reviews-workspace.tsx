"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import {
  listAdminReviews,
  moderateAdminReview,
} from "@/features/admin/actions/review-actions";
import { AdminPagination } from "@/features/admin/components/admin-pagination";
import { AdminReviewDetailDialog } from "@/features/admin/components/admin-review-detail-dialog";
import { AdminReviewsFilters } from "@/features/admin/components/admin-reviews-filters";
import { AdminReviewsHeader } from "@/features/admin/components/admin-reviews-header";
import { AdminReviewTakedownDialog } from "@/features/admin/components/admin-review-takedown-dialog";
import { AdminReviewsTable } from "@/features/admin/components/admin-reviews-table";
import type {
  AdminReview,
  AdminReviews,
  AdminReviewStatusFilter,
} from "@/features/admin/types";

const DEFAULT_SORT = "createdAt,desc";

/**
 * Interactive moderation screen. The server seeds the first page; filters,
 * sort, pagination and moderation go through the client server actions.
 */
export function AdminReviewsWorkspace({
  initialReviews,
}: {
  initialReviews: AdminReviews;
}) {
  const [reviews, setReviews] = useState(initialReviews);
  const [status, setStatus] = useState<AdminReviewStatusFilter>("todos");
  const [sort, setSort] = useState(DEFAULT_SORT);
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<AdminReview | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [takedown, setTakedown] = useState<AdminReview | null>(null);
  const [takedownError, setTakedownError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(0);
  const size = initialReviews.pageSize || 8;

  const query = useMemo(
    () => ({
      page,
      size,
      sort,
      ...(status !== "todos" ? { status } : {}),
    }),
    [page, size, sort, status],
  );

  useEffect(() => {
    const current = ++requestId.current;

    void listAdminReviews(query)
      .then((next) => {
        if (current === requestId.current) {
          setReviews(next);
          setLoadError(null);
        }
      })
      .catch(() => {
        if (current === requestId.current) {
          setLoadError("No se pudieron cargar las reseñas.");
        }
      });
  }, [query]);

  async function reload() {
    const current = ++requestId.current;

    try {
      const next = await listAdminReviews(query);
      if (current === requestId.current) {
        setReviews(next);
        setLoadError(null);
      }
    } catch {
      if (current === requestId.current) {
        setLoadError("No se pudieron cargar las reseñas.");
      }
    }
  }

  function changeStatus(next: AdminReviewStatusFilter) {
    setStatus(next);
    setPage(1);
  }

  function toggleSort() {
    setSort((current) =>
      current.endsWith(",asc")
        ? current.replace(/,asc$/, ",desc")
        : current.replace(/,desc$/, ",asc"),
    );
    setPage(1);
  }

  function openDetail(review: AdminReview) {
    setDetailError(null);
    setDetail(review);
  }

  function openTakedown(review: AdminReview) {
    setDetail(null);
    setTakedownError(null);
    setTakedown(review);
  }

  async function publish(review: AdminReview) {
    setBusy(true);
    try {
      const result = await moderateAdminReview(review.id, "approved", undefined);

      if (result.ok) {
        setDetail(null);
        setMessage("Reseña publicada.");
        await reload();
      } else {
        setDetailError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  async function confirmTakedown(reason: string) {
    if (!takedown) {
      return;
    }

    setBusy(true);
    try {
      const result = await moderateAdminReview(takedown.id, "rejected", reason);

      if (result.ok) {
        setTakedown(null);
        setMessage("Reseña dada de baja.");
        await reload();
      } else {
        setTakedownError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  const pageSize = reviews.pageSize || size;
  const pageCount = Math.max(1, Math.ceil(reviews.total / pageSize));
  const first = reviews.items.length ? (page - 1) * pageSize + 1 : 0;
  const last = reviews.items.length ? first + reviews.items.length - 1 : 0;

  return (
    <div className="flex flex-col gap-6">
      <AdminReviewsHeader reviews={reviews} />
      <AdminReviewsFilters
        reviews={reviews}
        status={status}
        sort={sort}
        onStatusChange={changeStatus}
        onSortChange={toggleSort}
      />

      {message ? (
        <p role="status" className="text-sm text-wf-ink-secondary">
          {message}
        </p>
      ) : null}
      {loadError ? (
        <p role="alert" className="text-sm text-wf-ink-secondary">
          {loadError}
        </p>
      ) : null}

      <AdminReviewsTable
        reviews={reviews}
        onView={openDetail}
        onTakedown={openTakedown}
      />

      <AdminPagination
        label={`Mostrando ${first}–${last} de ${reviews.total} reseñas`}
        pageCount={pageCount}
        current={page}
        onPageChange={setPage}
      />

      {detail ? (
        <AdminReviewDetailDialog
          review={detail}
          busy={busy}
          error={detailError}
          onClose={() => setDetail(null)}
          onPublish={() => void publish(detail)}
          onTakedown={() => openTakedown(detail)}
        />
      ) : null}

      {takedown ? (
        <AdminReviewTakedownDialog
          review={takedown}
          busy={busy}
          error={takedownError}
          onCancel={() => {
            setTakedown(null);
            setTakedownError(null);
          }}
          onConfirm={(reason) => void confirmTakedown(reason)}
        />
      ) : null}
    </div>
  );
}
