import type { Metadata } from "next";
import { Suspense } from "react";

import { PaymentPage } from "@/features/checkout/pages/payment-page";

export const metadata: Metadata = {
  title: "Pago",
};

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}>
      <PaymentPage />
    </Suspense>
  );
}
