import type { Metadata } from "next";
import { Suspense } from "react";

import { AdminReviewsPage } from "@/features/admin";

export const metadata: Metadata = {
  title: "Reseñas",
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}>
      <AdminReviewsPage />
    </Suspense>
  );
}
