import { CheckoutSteps } from "@/features/checkout/components/checkout-steps";
import { Breadcrumbs } from "@/features/product/components/breadcrumbs";
import Link from "next/link";
import { Suspense } from "react";

type Status = "success" | "failure" | "pending";

const COPY: Record<Status, { title: string; message: string }> = {
  success: {
    title: "¡Pago aprobado!",
    message: "Tu pedido fue confirmado. Te enviamos el detalle por email.",
  },
  failure: {
    title: "No pudimos procesar el pago",
    message: "La operación fue rechazada. Podés intentar nuevamente con otro medio de pago.",
  },
  pending: {
    title: "Pago pendiente",
    message: "Estamos esperando la confirmación del pago. Te avisaremos por email cuando se acredite.",
  },
};

export default function Page({
  params,
}: {
  params: Promise<{ status: string }>;
}) {
  return (
    <Suspense fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}>
      <CheckoutResultContent paramsPromise={params} />
    </Suspense>
  );
}

async function CheckoutResultContent({
  paramsPromise,
}: {
  paramsPromise: Promise<{ status: string }>;
}) {
  const { status } = await paramsPromise;
  const key = (status in COPY ? status : "pending") as Status;
  const copy = COPY[key];

  return (
    <>
      <Breadcrumbs
        size="md"
        items={[
          { label: "Inicio", href: "/" },
          { label: "Resultado del pago" },
        ]}
      />

      <section className="px-12 py-10">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-8">
          <CheckoutSteps currentStep={4} />

          <div className="mx-auto flex max-w-xl flex-col items-center gap-4 rounded-wf-md border border-wf-line bg-wf-surface p-10 text-center">
            <h1 className="text-2xl font-bold text-wf-ink">{copy.title}</h1>
            <p className="text-sm text-wf-ink-secondary">{copy.message}</p>
            <Link
              href="/"
              className="mt-2 rounded-wf-sm bg-wf-inverse px-5 py-2 text-sm font-bold text-wf-on-inverse"
            >
              Volver a la tienda
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
