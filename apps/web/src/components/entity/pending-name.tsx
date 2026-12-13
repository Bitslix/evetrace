import { LoaderCircleIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Hover text for an id whose name is not in yet. Every new character, corp or alliance gets its
 * name from ESI within about a minute (the visitor's fetch, the killmail pull or the name sweep),
 * and the pages showing it poll until then.
 */
export const NAME_PENDING = "Name not loaded yet: EVETrace is fetching it from ESI, usually within a minute.";

/** How a pending name is shown: the worker's state when known, and whether the view polls for it. */
export interface NamePending {
  /** "updating from ESI · queue position 2 · about 10 s" */
  status?: string | null;
  /** The view refetches by itself until the name is in. */
  live?: boolean;
}

/** The tooltip text for a name still being fetched. */
export const namePendingTitle = ({ status, live }: NamePending = {}) =>
  [
    NAME_PENDING,
    status && `Now: ${status}.`,
    live ? "This view fills it in by itself." : "Reload in a moment to see it.",
  ]
    .filter(Boolean)
    .join(" ");

/** "#98501267" with a spinner, for an entity whose name is still being fetched. */
export function PendingName({
  id,
  pending,
  className,
}: {
  id: number;
  pending?: NamePending;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex min-w-0 items-center gap-1 text-muted-foreground", className)}
      title={namePendingTitle(pending)}
      data-ui="pending-name"
    >
      <LoaderCircleIcon className="size-3 shrink-0 animate-spin text-primary" aria-hidden />
      <span className="truncate tabular-nums">#{id}</span>
      <span className="sr-only">(name loading)</span>
    </span>
  );
}
