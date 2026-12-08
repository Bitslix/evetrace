import { CircleAlertIcon, ClockIcon, LoaderCircleIcon } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import type { RefreshStatus } from "@/lib/data/queue";

/** "about 40 s", "about 3 min" – short waits in seconds, longer ones in minutes. */
function wait(sec: number): string {
  if (sec < 60) return `about ${Math.max(5, Math.round(sec / 5) * 5)} s`;
  if (sec < 3600) return `about ${Math.round(sec / 60)} min`;
  return `about ${Math.round(sec / 3600)} h`;
}

interface Hint {
  text: string;
  /** Longer explanation for the title tooltip. */
  title: string;
  icon: "spin" | "clock" | "alert";
  /** Poll interval while waiting; null = stop polling. */
  pollMs: number | null;
}

function describe(s: RefreshStatus, now: number): Hint {
  const place = s.position ? `queue position ${s.position}` : "queued";
  if (s.state === "failed")
    return {
      text: "ESI fetch failed",
      title: "The worker gave up on this entity after several attempts. It is retried with the next sweep.",
      icon: "alert",
      pollMs: null,
    };
  if (s.esiOffline)
    return {
      text: `waiting for ESI · ${place}`,
      title: "ESI is offline (daily downtime around 11:00 UTC). The fetch continues once it is back.",
      icon: "clock",
      pollMs: 30_000,
    };
  if (!s.workerOnline)
    return {
      text: `${place} · updater offline`,
      title:
        "The fetch is queued, but the background updater is not running right now. This page fills in once it is back.",
      icon: "clock",
      pollMs: 30_000,
    };
  if (s.state === "running")
    return {
      text: "fetching from ESI now…",
      title: "The worker is loading this entity.",
      icon: "spin",
      pollMs: 3000,
    };
  if (s.state === "retrying")
    return {
      text: `ESI request failed · retry ${(s.retryAt ?? now) - now < 60 ? "in a moment" : `in ${wait((s.retryAt ?? now) - now)}`}`,
      title: "The last attempt failed; the worker tries again automatically.",
      icon: "clock",
      pollMs: 10_000,
    };
  if (s.state === "queued")
    return {
      text: `updating from ESI · ${place}${s.etaSec ? ` · ${wait(s.etaSec)}` : ""}`,
      title: `${(s.position ?? 1) - 1} fetches are ahead of this one in the worker's queue. The time is an estimate from recent run times.`,
      icon: "spin",
      pollMs: s.etaSec && s.etaSec > 120 ? 15_000 : 4000,
    };
  return {
    text: "updating from ESI…",
    title: "The worker has just loaded this entity; the page catches up in a moment.",
    icon: "spin",
    pollMs: 4000,
  };
}

/**
 * Live state of the worker's fetch of this entity: queue position and a rough wait, or why it
 * is not moving (updater offline, ESI downtime). Polls the page while there is something to wait for.
 */
export function RefreshStatusHint({ status, className }: { status: RefreshStatus; className?: string }) {
  const now = Math.floor(Date.now() / 1000);
  const hint = describe(status, now);
  const Icon = hint.icon === "spin" ? LoaderCircleIcon : hint.icon === "clock" ? ClockIcon : CircleAlertIcon;
  return (
    <span
      className={`flex items-center gap-1 ${hint.icon === "alert" ? "text-red-700 dark:text-red-400" : ""} ${className ?? ""}`}
      title={hint.title}
      data-ui="refresh-status"
      data-state={status.state}
    >
      <Icon className={`size-3.5 shrink-0 ${hint.icon === "spin" ? "animate-spin" : ""}`} />
      {hint.text}
      {hint.pollMs && <AutoRefresh key={hint.pollMs} intervalMs={hint.pollMs} maxTries={240} />}
    </span>
  );
}
