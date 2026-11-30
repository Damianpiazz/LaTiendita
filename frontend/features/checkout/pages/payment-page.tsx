import { BenefitsBar } from "@/components/layout/benefits-bar";
import { CheckoutSteps } from "@/features/checkout/components/checkout-steps";
import { PaymentView } from "@/features/checkout/components/payment-view";
import { Breadcrumbs } from "@/features/product/components/breadcrumbs";
import { getProducts } from "@/features/product/services/catalog.service";

/** `Checkout Payment Wireframe`: the last step before Mercado Pago's hosted checkout. */
export async function PaymentPage() {
  const products = await getProducts();

  return (
    <>
      <Breadcrumbs
        size="md"
        items={[
          { label: "Inicio", href: "/" },
          { label: "Carrito", href: "/carrito" },
          { label: "Envío", href: "/checkout/envio" },
          { label: "Pago" },
        ]}
      />

      <section className="px-12 py-10">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-8">
          <CheckoutSteps currentStep={3} />

          <h1 className="text-2xl font-bold text-wf-ink">Pago</h1>

          <PaymentView products={products} />
        </div>
      </section>

      <BenefitsBar />
    </>
  );
}
