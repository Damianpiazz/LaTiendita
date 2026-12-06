import type { Metadata } from "next";
import { Suspense } from "react";

import { BenefitsBar } from "@/components/layout/benefits-bar";
import { CheckoutSteps } from "@/features/checkout/components/checkout-steps";
import { CheckoutConfirmationClient } from "@/features/checkout/components/checkout-confirmation-client";
import {
  findOrderIdByOrderNumber,
  getPaymentByExternalReference,
} from "@/features/checkout/services/checkout.service";
import { Breadcrumbs } from "@/features/product/components/breadcrumbs";

export const metadata: Metadata = {
  title: "Confirmación de pago",
};

type PageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function normalizeOne(raw: string | undefined): "approved" | "pending" | "failure" | "unknown" {
  const value = (raw ?? "").trim().toLowerCase();
  if (["approved", "paid", "accredited"].includes(value)) return "approved";
  if (["pending", "in_process", "inprocess", "in process"].includes(value)) return "pending";
  if (["rejected", "failure", "cancelled", "canceled", "null", "charged_back"].includes(value)) {
    return "failure";
  }
  return "unknown";
}

function normalizeStatus(
  paymentStatus: string | undefined,
  queryStatus: string | undefined,
): "approved" | "pending" | "failure" | "unknown" {
  const fromPayment = normalizeOne(paymentStatus);
  const fromQuery = normalizeOne(queryStatus);
  if (fromPayment === "approved" || fromQuery === "approved") return "approved";
  if (fromPayment === "failure" || fromQuery === "failure") return "failure";
  if (fromPayment === "pending" || fromQuery === "pending") return "pending";
  return "unknown";
}

export default function CheckoutConfirmationPage({ searchParams }: PageProps) {
  return (
    <>
      <Breadcrumbs
        size="md"
        items={[
          { label: "Inicio", href: "/" },
          { label: "Carrito", href: "/carrito" },
          { label: "Confirmación" },
        ]}
      />
      <section className="px-12 py-10">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-8">
          <CheckoutSteps currentStep={3} />
          <Suspense fallback={<div className="min-h-[20vh]" aria-busy="true" />}>
            <CheckoutConfirmationContent searchParamsPromise={searchParams} />
          </Suspense>
        </div>
      </section>
      <BenefitsBar />
    </>
  );
}

async function CheckoutConfirmationContent({
  searchParamsPromise,
}: {
  searchParamsPromise: PageProps["searchParams"];
}) {
  const params = await searchParamsPromise;
  const externalReference = first(params.external_reference)?.trim();
  const queryStatus = first(params.status) ?? first(params.collection_status);

  const payment = externalReference
    ? await getPaymentByExternalReference(externalReference).catch(() => null)
    : null;

  const status = normalizeStatus(payment?.status, queryStatus);
  let resolvedOrderId = payment?.orderId;
  if (!resolvedOrderId && externalReference) {
    resolvedOrderId = (await findOrderIdByOrderNumber(externalReference).catch(() => null)) ?? undefined;
  }
  const reference = payment?.externalReference ?? externalReference;

  return (
    <CheckoutConfirmationClient
      status={status}
      orderId={resolvedOrderId}
      orderReference={reference}
    />
  );
}
