// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { AdminReview, AdminReviews } from "@/features/admin/types";

const actions = vi.hoisted(() => ({
  listAdminReviews: vi.fn(),
  moderateAdminReview: vi.fn(),
}));

vi.mock("@/features/admin/actions/review-actions", () => actions);

import { AdminReviewsWorkspace } from "./admin-reviews-workspace";

const approved: AdminReview = {
  id: "review-approved",
  productId: "7",
  customerId: "customer-1",
  orderId: 1042,
  rating: 5,
  title: "Excelente sonido",
  body: "La batería dura todo el día y la cancelación de ruido funciona muy bien.",
  status: "approved",
  helpfulVotes: 18,
  moderationReason: null,
  createdAt: "2026-10-12T10:00:00Z",
  updatedAt: "2026-10-12T10:00:00Z",
};

const rejected: AdminReview = {
  ...approved,
  id: "review-rejected",
  title: "Promoción disfrazada",
  status: "rejected",
  moderationReason: "Spam",
};

const pending: AdminReview = {
  ...approved,
  id: "review-pending",
  title: "Todavía sin moderar",
  status: "pending",
};

const reviews: AdminReviews = {
  items: [approved, rejected, pending],
  pageSize: 8,
  total: 3,
  counts: { all: 4, approved: 2, rejected: 1, pending: 1 },
};

function renderWorkspace(initial = reviews) {
  return render(<AdminReviewsWorkspace initialReviews={initial} />);
}

describe("AdminReviewsWorkspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    actions.listAdminReviews.mockResolvedValue(reviews);
    actions.moderateAdminReview.mockImplementation(
      async (id: string, status: string) => ({
        ok: true,
        review: { ...approved, id, status },
      }),
    );
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the moderation queue with the status counters", () => {
    renderWorkspace();

    expect(
      screen.getByText("4 reseñas · 2 publicadas · 1 dada de baja · 1 pendiente"),
    ).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Excelente sonido/ })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Promoción disfrazada/ })).toBeInTheDocument();
    expect(screen.getByText("Publicada")).toBeInTheDocument();
    expect(screen.getByText("Dada de baja")).toBeInTheDocument();
    expect(screen.getByText("Pendiente")).toBeInTheDocument();
  });

  it("filters the queue by status tab", async () => {
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: /Dadas de baja/ }));

    await waitFor(() =>
      expect(actions.listAdminReviews).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "rejected", page: 1 }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: /Pendientes/ }));

    await waitFor(() =>
      expect(actions.listAdminReviews).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: "pending" }),
      ),
    );

    fireEvent.click(screen.getByRole("button", { name: /^Todos/ }));

    await waitFor(() =>
      expect(actions.listAdminReviews).toHaveBeenLastCalledWith(
        expect.not.objectContaining({ status: expect.anything() }),
      ),
    );
  });

  it("toggles the date order", async () => {
    renderWorkspace();

    fireEvent.click(screen.getByRole("button", { name: "Ordenar: Fecha ↓" }));

    await waitFor(() =>
      expect(actions.listAdminReviews).toHaveBeenLastCalledWith(
        expect.objectContaining({ sort: "createdAt,asc" }),
      ),
    );
    expect(
      screen.getByRole("button", { name: "Ordenar: Fecha ↑" }),
    ).toBeInTheDocument();
  });

  it("requires a reason before taking a published review down", async () => {
    renderWorkspace();

    const row = screen.getByRole("row", { name: /Excelente sonido/ });
    fireEvent.click(within(row).getByRole("button", { name: /Dar de baja/ }));

    const dialog = screen.getByRole("dialog");
    const confirm = within(dialog).getByRole("button", { name: "Dar de baja" });
    expect(confirm).toBeDisabled();

    fireEvent.change(within(dialog).getByLabelText(/Motivo/), {
      target: { value: "Contenido ofensivo" },
    });
    expect(within(dialog).getByText("18/500")).toBeInTheDocument();
    expect(confirm).toBeEnabled();

    fireEvent.click(confirm);

    await waitFor(() =>
      expect(actions.moderateAdminReview).toHaveBeenCalledWith(
        "review-approved",
        "rejected",
        "Contenido ofensivo",
      ),
    );
    await waitFor(() =>
      expect(actions.listAdminReviews).toHaveBeenCalledTimes(2),
    );
    expect(await screen.findByText("Reseña dada de baja.")).toBeInTheDocument();
  });

  it("fills the reason from a quick pick", () => {
    renderWorkspace();

    const row = screen.getByRole("row", { name: /Excelente sonido/ });
    fireEvent.click(within(row).getByRole("button", { name: /Dar de baja/ }));

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Spam" }));

    expect(within(dialog).getByLabelText(/Motivo/)).toHaveValue("Spam");
  });

  it("keeps the dialog open and shows the error when moderation fails", async () => {
    actions.moderateAdminReview.mockResolvedValueOnce({
      ok: false,
      error: "Ingresá un motivo para dar de baja la reseña.",
    });

    renderWorkspace();

    const row = screen.getByRole("row", { name: /Excelente sonido/ });
    fireEvent.click(within(row).getByRole("button", { name: /Dar de baja/ }));
    const dialog = screen.getByRole("dialog");

    fireEvent.change(within(dialog).getByLabelText(/Motivo/), {
      target: { value: "Spam" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Dar de baja" }));

    expect(
      await screen.findByText("Ingresá un motivo para dar de baja la reseña."),
    ).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(actions.listAdminReviews).toHaveBeenCalledTimes(1);
  });

  it("publishes a pending review from its detail popup", async () => {
    renderWorkspace();

    const row = screen.getByRole("row", { name: /Todavía sin moderar/ });
    fireEvent.click(within(row).getByRole("button", { name: /Ver/ }));

    const dialog = screen.getByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Publicar reseña" }));

    await waitFor(() =>
      expect(actions.moderateAdminReview).toHaveBeenCalledWith(
        "review-pending",
        "approved",
        undefined,
      ),
    );
    expect(await screen.findByText("Reseña publicada.")).toBeInTheDocument();
  });

  it("shows the takedown reason of a rejected review without offering the action again", () => {
    renderWorkspace();

    const row = screen.getByRole("row", { name: /Promoción disfrazada/ });
    expect(
      within(row).queryByRole("button", { name: /Dar de baja/ }),
    ).not.toBeInTheDocument();

    fireEvent.click(within(row).getByRole("button", { name: /Ver/ }));

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Spam")).toBeInTheDocument();
    expect(
      within(dialog).queryByRole("button", { name: "Dar de baja" }),
    ).not.toBeInTheDocument();
  });
});
