import type { Metadata } from "next";
import { Suspense } from "react";

import { CategoriesPage } from "@/features/category/pages/categories-page";

export const metadata: Metadata = {
  title: "Categorías",
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}>
      <CategoriesPage />
    </Suspense>
  );
}
