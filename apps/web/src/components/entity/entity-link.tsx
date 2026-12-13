import Link from "next/link";
import { cn } from "@/lib/utils";
import { EntityImage, type EntityKind } from "./entity-image";
import { type NamePending, PendingName } from "./pending-name";

export const entityHref = (kind: EntityKind, id: number) => `/${kind}/${id}`;

/** Inline link to a character/corp/alliance with a small image and optional ticker. */
export function EntityLink({
  kind,
  id,
  name,
  ticker,
  image = true,
  size = 20,
  className,
  pending,
}: {
  kind: EntityKind;
  id: number | null | undefined;
  name: string | null | undefined;
  ticker?: string | null;
  image?: boolean;
  size?: number;
  className?: string;
  /** For a name not loaded yet: what the tooltip says about its fetch. */
  pending?: NamePending;
}) {
  if (!id) return <span className="text-muted-foreground">–</span>;
  return (
    <Link
      href={entityHref(kind, id)}
      className={cn(
        "inline-flex min-w-0 items-center gap-2 align-middle hover:text-primary hover:underline-offset-4",
        className,
      )}
    >
      {image && <EntityImage kind={kind} id={id} size={size} />}
      {name ? <span className="truncate">{name}</span> : <PendingName id={id} pending={pending} />}
      {ticker && <span className="shrink-0 tabular-nums text-xs text-muted-foreground">[{ticker}]</span>}
    </Link>
  );
}
