import type { Metadata } from "next";
import { Suspense } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";
import { ProfilePurchases } from "@/features/customer/components/profile-purchases";
import { getCustomerProfile } from "@/features/customer/services/customer.service";

export const metadata: Metadata = {
  title: "Mis pedidos",
};

export default function OrdersPage() {
  return (
    <AccountPageShell
      title="Mis pedidos"
      description="Consultá el estado y el detalle de cada una de tus compras."
    >
      <Suspense fallback={<div className="min-h-[30vh]" aria-busy="true" />}>
        <OrdersContent />
      </Suspense>
    </AccountPageShell>
  );
}

async function OrdersContent() {
  const profile = await getCustomerProfile();

  return <ProfilePurchases orders={profile.orders} />;
}
