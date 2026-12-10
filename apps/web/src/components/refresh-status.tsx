import { CircleAlertIcon, ClockIcon, LoaderCircleIcon } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import type { RefreshStatus } from "@/lib/data/queue";

/** "about 40 s", "about 3 min" – short waits in seconds, longer ones in minutes. */
function wait(sec: number): string {
  if (sec < 60) return `about ${Math.max(5, Math.round(sec / 5) * 5)} s`;
  if (sec < 3600) return `about ${Math.round(sec / 60)} min`;
  return `about ${Math.round(sec / 3600)} h`;
}

export interface StatusHint {
  text: string;
  /** Longer explanation for the title tooltip. */
  title: string;
  icon: "spin" | "clock" | "alert";
  /** Poll interval while waiting; null = stop polling. */
  pollMs: number | null;
}

/** Wording of the job-specific states; the default is the entity fetch from ESI. */
export interface StatusCopy {
  failed: string;
  failedTitle: string;
  running: string;
  runningTitle: string;
  /** Prefix of "… · retry in 2 min" after a failed attempt. */
  retrying: string;
  /** Prefix of "… · retry in 2 min" when the job was put back without an error. */
  deferred: string;
  deferredTitle: string;
  /** Prefix of "… · queue position 3 · about 40 s". */
  queued: string;
  /** Plural noun for the queued tooltip: "3 fetches are ahead of this one". */
  queuedNoun: string;
  idle: string;
  idleTitle: string;
}

export const ESI_FETCH_COPY: StatusCopy = {
  failed: "ESI fetch failed",
  failedTitle: "The worker gave up on this entity after several attempts. It is retried with the next sweep.",
  running: "fetching from ESI now…",
  runningTitle: "The worker is loading this entity.",
  retrying: "ESI request failed",
  deferred: "ESI request failed",
  deferredTitle: "The last attempt failed; the worker tries again automatically.",
  queued: "updating from ESI",
  queuedNoun: "fetches",
  idle: "updating from ESI…",
  idleTitle: "The worker has just loaded this entity; the page catches up in a moment.",
};

/** The line to show for a job's state, and how often to poll the page while it is not done. */
export function describeStatus(s: RefreshStatus, now: number, copy: StatusCopy): StatusHint {
  const place = s.position ? `queue position ${s.position}` : "queued";
  if (s.state === "failed")
    return {
      text: copy.failed,
      title: copy.failedTitle,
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
      text: copy.running,
      title: copy.runningTitle,
      icon: "spin",
      pollMs: 3000,
    };
  const retryIn = (s.retryAt ?? now) - now < 60 ? "in a moment" : `in ${wait((s.retryAt ?? now) - now)}`;
  if (s.state === "deferred")
    return {
      text: `${copy.deferred} · retry ${retryIn}`,
      title: copy.deferredTitle,
      icon: "clock",
      pollMs: 10_000,
    };
  if (s.state === "retrying")
    return {
      text: `${copy.retrying} · retry ${retryIn}`,
      title: "The last attempt failed; the worker tries again automatically.",
      icon: "clock",
      pollMs: 10_000,
    };
  if (s.state === "queued")
    return {
      text: `${copy.queued} · ${place}${s.etaSec ? ` · ${wait(s.etaSec)}` : ""}`,
      title: `${(s.position ?? 1) - 1} ${copy.queuedNoun} are ahead of this one in the worker's queue. The time is an estimate from recent run times.`,
      icon: "spin",
      pollMs: s.etaSec && s.etaSec > 120 ? 15_000 : 4000,
    };
  return {
    text: copy.idle,
    title: copy.idleTitle,
    icon: "spin",
    pollMs: 4000,
  };
}

/**
 * Live state of the worker's fetch of this entity: queue position and a rough wait, or why it
 * is not moving (updater offline, ESI downtime). Polls the page while there is something to wait for.
 */
export function RefreshStatusHint({
  status,
  className,
  copy = ESI_FETCH_COPY,
}: {
  status: RefreshStatus;
  className?: string;
  /** Texts for a job other than the entity fetch. */
  copy?: StatusCopy;
}) {
  const now = Math.floor(Date.now() / 1000);
  const hint = describeStatus(status, now, copy);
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
