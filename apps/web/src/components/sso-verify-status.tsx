"use client";

import { CircleAlertIcon, CircleCheckIcon, LoaderCircleIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import type { SsoResponse } from "@/app/api/sso/[state]/route";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useWorkerFetch } from "@/lib/use-worker-fetch";

function Shell({
  icon,
  title,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className="mx-auto mt-12 max-w-md" data-ui="sso-verify">
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        {icon}
        <h1 className="text-lg font-semibold">{title}</h1>
        {children}
      </CardContent>
    </Card>
  );
}

function Failed({ message, back }: { message: string; back: string }) {
  return (
    <Shell icon={<CircleAlertIcon className="size-8 text-destructive" />} title="Verification failed">
      <p className="text-sm text-muted-foreground">{message}</p>
      <div className="flex gap-2">
        <Button asChild>
          <a href={`/auth/eve/login?return=${encodeURIComponent(back)}`}>Try again</a>
        </Button>
        <Button asChild variant="ghost">
          <a href={back}>Back</a>
        </Button>
      </div>
    </Shell>
  );
}

/** Waits for the worker to check an EVE SSO login, then opens the linked pilot's page. */
function Waiting({ state, back }: { state: string; back: string }) {
  const router = useRouter();
  const { result, error } = useWorkerFetch<SsoResponse>(`/api/sso/${state}`);
  const linked = result?.status === "ready" && "characterId" in result ? result.characterId : null;

  useEffect(() => {
    if (linked) router.replace(`/character/${linked}`);
  }, [linked, router]);

  if (linked)
    return (
      <Shell
        icon={<CircleCheckIcon className="size-8 text-emerald-600 dark:text-emerald-400" />}
        title="Verified"
      >
        <p className="text-sm text-muted-foreground">Opening your pilot…</p>
      </Shell>
    );
  if (result?.status === "ready" && "error" in result) return <Failed message={result.error} back={back} />;
  if (error) return <Failed message={`The check did not finish (${error}).`} back={back} />;
  return (
    <Shell
      icon={<LoaderCircleIcon className="size-8 animate-spin text-primary" aria-hidden />}
      title="Checking with EVE Online…"
    >
      <p className="text-sm text-muted-foreground">Reading your skill points. This takes a few seconds.</p>
    </Shell>
  );
}

export function SsoVerifyStatus({ state, back, valid }: { state: string; back: string; valid: boolean }) {
  if (!valid)
    return (
      <Failed
        message="This login expired or was opened in another browser. Start it again from your pilot's page."
        back={back}
      />
    );
  return <Waiting state={state} back={back} />;
}
