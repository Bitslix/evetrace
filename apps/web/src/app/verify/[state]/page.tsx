import { isSsoState } from "@evetrace/shared";
import type { Metadata } from "next";
import { Suspense } from "react";
import { SsoVerifyStatus } from "@/components/sso-verify-status";
import { Skeleton } from "@/components/ui/skeleton";
import { get } from "@/lib/data/db";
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
  const raw = (await searchParams).return;
  const back = safeReturn(typeof raw === "string" ? raw : null);
  // The pilot whose page the button was on, to tell the visitor when they picked another one at EVE.
  const fromId = Number(/^\/character\/(\d+)$/.exec(back)?.[1]) || null;
  const from = fromId
    ? {
        id: fromId,
        name: get<{ name: string | null }>(`select name from characters where id = ?`, fromId)?.name ?? null,
      }
    : null;
  return <SsoVerifyStatus state={state} back={back} from={from} valid={isSsoState(state)} />;
}
