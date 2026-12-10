import type { ReactNode } from "react";
import { RefreshStatusHint } from "@/components/refresh-status";
import type { RefreshStatus } from "@/lib/data/queue";
import { SITE_URL } from "@/lib/site-url";
import { EntityImage, type EntityKind } from "./entity-image";
import { PermalinkButton } from "./permalink-button";

const KIND_LABEL: Record<EntityKind, string> = {
  character: "Character",
  corporation: "Corporation",
  alliance: "Alliance",
};

/**
 * Dossier head shared by character, corporation and alliance pages, built as a board of tiles:
 * portrait, name band, then one tile per figure. On wide screens the figures sit beside the
 * name instead of under it, so the whole head stays one row tall.
 */
export function EntityHeader({
  kind,
  id,
  title,
  ticker,
  subtitle,
  badges,
  stats,
  actions,
  updating = null,
}: {
  kind: EntityKind;
  id: number;
  title: string;
  ticker?: string | null;
  subtitle?: ReactNode;
  badges?: ReactNode;
  stats?: ReactNode;
  actions?: ReactNode;
  /** Worker is still fetching details from ESI: show where it stands and refresh the page until done. */
  updating?: RefreshStatus | null;
}) {
  return (
    <section className="grid gap-board sm:grid-cols-[auto_minmax(0,1fr)] 3xl:grid-cols-[auto_minmax(0,1.1fr)_minmax(0,1fr)]">
      <div
        className="rise relative aspect-square max-h-[min(40svh,22rem)] overflow-hidden rounded-lg bg-card sm:aspect-auto sm:max-h-none sm:min-h-[clamp(9rem,12cqi,16rem)] sm:w-[clamp(9rem,12cqi,16rem)]"
        style={{ "--i": 0 } as React.CSSProperties}
      >
        <EntityImage
          kind={kind}
          id={id}
          size={256}
          alt={title}
          eager
          className="absolute inset-0 size-full rounded-none object-cover object-top"
        />
      </div>

      <div
        className="rise flex min-w-0 flex-col justify-between gap-4 rounded-lg bg-card p-[clamp(1rem,1.5cqi,2rem)]"
        style={{ "--i": 1 } as React.CSSProperties}
      >
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              {KIND_LABEL[kind]}
              {ticker && <span className="font-medium text-primary">[{ticker}]</span>}
              {updating && <RefreshStatusHint status={updating} />}
            </div>
            <h1 className="display mt-2 line-clamp-2 text-[clamp(2.25rem,4.2cqi,5.5rem)] break-words">
              {title}
            </h1>
          </div>
          <div className="-mt-1 -mr-1 flex gap-2">
            {actions}
            <PermalinkButton url={`${SITE_URL}/${kind}/${id}`} kind={kind} />
          </div>
        </div>
        {(subtitle || badges) && (
          <div className="space-y-3">
            {subtitle && <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{subtitle}</div>}
            {badges && <div className="flex flex-wrap gap-1.5">{badges}</div>}
          </div>
        )}
      </div>

      {stats && (
        <div className="flex flex-wrap content-start gap-board sm:col-span-2 3xl:col-span-1 [&>*]:flex-[1_1_11rem] [&>*]:rise [&>*]:flex [&>*]:flex-col [&>*]:justify-between [&>*]:gap-2 [&>*]:rounded-lg [&>*]:bg-card [&>*]:p-[clamp(0.75rem,1cqi,1.25rem)]">
          {stats}
        </div>
      )}
    </section>
  );
}
