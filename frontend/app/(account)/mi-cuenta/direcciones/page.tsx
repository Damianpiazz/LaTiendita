import type { Metadata } from "next";
import { Suspense } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";
import { AddressManager } from "@/features/customer/components/address-manager";
import { getShippingAddresses } from "@/features/shipment/services/shipping.service";

export const metadata: Metadata = {
  title: "Direcciones",
};

export default function AddressesPage() {
  return (
    <AccountPageShell
      title="Direcciones"
      description="Administrá las direcciones de entrega de tus futuras compras."
    >
      <Suspense fallback={<div className="min-h-[30vh]" aria-busy="true" />}>
        <AddressesContent />
      </Suspense>
    </AccountPageShell>
  );
}

async function AddressesContent() {
  const addresses = await getShippingAddresses();

  return <AddressManager addresses={addresses} />;
}
