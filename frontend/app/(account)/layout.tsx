import { Suspense } from "react";
import { connection } from "next/server";

import { SiteFooter } from "@/components/layout/site-footer";
import { SiteHeaderSession } from "@/components/layout/site-header-session";

async function AccountContent({ children }: { children: React.ReactNode }) {
  // Account pages read the session cookie through their services, so they must
  // render at request time; `connection()` inside the Suspense boundary defers
  // them and keeps the surrounding shell prerenderable under Cache Components.
  await connection();

  return <>{children}</>;
}

/**
 * Customer account shell: the public header and footer, with the header chip
 * following the real session on the client. The protected content is deferred
 * behind `connection()` inside a Suspense boundary, so pages that read the
 * session cookie do not break static prerendering.
 */
export default function AccountLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-wf-canvas">
      <SiteHeaderSession />
      <main className="flex-1">
        <Suspense
          fallback={<div className="min-h-[50vh] bg-wf-canvas" aria-busy="true" />}
        >
          <AccountContent>{children}</AccountContent>
        </Suspense>
      </main>
      <SiteFooter />
    </div>
  );
}
