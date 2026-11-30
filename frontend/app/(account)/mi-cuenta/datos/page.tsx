import type { Metadata } from "next";
import { Suspense } from "react";

import { AccountPageShell } from "@/features/customer/components/account-page-shell";
import { ProfileForm } from "@/features/customer/components/profile-form";
import { getCustomerProfile } from "@/features/customer/services/customer.service";

export const metadata: Metadata = {
  title: "Datos personales",
};

export default function PersonalDataPage() {
  return (
    <AccountPageShell
      title="Datos personales"
      description="Actualizá tu nombre, apellido y teléfono de contacto."
    >
      <Suspense fallback={<div className="min-h-[30vh]" aria-busy="true" />}>
        <PersonalDataContent />
      </Suspense>
    </AccountPageShell>
  );
}

async function PersonalDataContent() {
  const profile = await getCustomerProfile();

  return <ProfileForm profile={profile} />;
}
