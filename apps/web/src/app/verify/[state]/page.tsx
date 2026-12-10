import { isSsoState } from "@evetrace/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SsoVerifyStatus } from "@/components/sso-verify-status";
import { Skeleton } from "@/components/ui/skeleton";
import { safeReturn } from "@/lib/sso";

export const metadata: Metadata = { title: "Verifying pilot", robots: { index: false, follow: false } };

/** Where EVE SSO's callback lands: waits for the worker's check, then opens the pilot. */
export default function Page({ params, searchParams }: PageProps<"/verify/[state]">) {
  return (
    <Suspense fallback={<Skeleton className="mx-auto mt-12 h-48 max-w-md" />}>
      <Verify params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Verify({ params, searchParams }: PageProps<"/verify/[state]">) {
  const { state } = await params;
  const back = (await searchParams).return;
  return (
    <SsoVerifyStatus
      state={state}
      back={safeReturn(typeof back === "string" ? back : null)}
      valid={isSsoState(state)}
    />
  );
}
