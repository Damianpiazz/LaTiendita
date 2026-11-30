import type { Metadata } from "next";
import { Suspense } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";
import { ProfileActivity } from "@/features/customer/components/profile-activity";
import { getCustomerProfile } from "@/features/customer/services/customer.service";

export const metadata: Metadata = {
  title: "Actividad",
};

export default function ActivityPage() {
  return (
    <AccountPageShell
      title="Actividad"
      description="Pedidos y reseñas recientes de tu cuenta, de más nuevo a más viejo."
    >
      <Suspense fallback={<div className="min-h-[30vh]" aria-busy="true" />}>
        <ActivityContent />
      </Suspense>
    </AccountPageShell>
  );
}

async function ActivityContent() {
  const profile = await getCustomerProfile({ activityLimit: 50 });

  return <ProfileActivity activity={profile.activity} />;
}
