import { Suspense } from "react";

import { HomePage } from "@/features/home/pages/home-page";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <HomePage />
    </Suspense>
  );
}
