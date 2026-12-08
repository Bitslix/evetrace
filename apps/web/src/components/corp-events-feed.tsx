import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  FlagIcon,
  PencilIcon,
  ShieldIcon,
  UsersIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { EmptyState } from "@/components/empty-state";
import { EntityLink } from "@/components/entity/entity-link";
import { TimeAgo } from "@/components/time-ago";
import type { CorpTimelineEvent } from "@/lib/data/membership";
import { fmtDate } from "@/lib/format";

const FIELD: Record<string, string> = {
  name: "Renamed",
  ticker: "Ticker changed",
  ceo_id: "New CEO",
  tax_rate: "Tax rate changed",
  war_eligible: "War eligibility changed",
  faction_id: "Faction changed",
};

function describe(e: CorpTimelineEvent): { icon: ReactNode; tone: string; body: ReactNode } {
  switch (e.type) {
    case "founded":
      return { icon: <FlagIcon className="size-3.5" />, tone: "text-primary", body: "Corporation founded" };
    case "alliance_join":
      return {
        icon: <ShieldIcon className="size-3.5" />,
        tone: "text-[var(--series-3)]",
        body: (
          <>
            Joined alliance <EntityLink kind="alliance" id={e.allianceId} name={e.name} size={16} />
          </>
        ),
      };
    case "alliance_leave":
      return {
        icon: <ShieldIcon className="size-3.5" />,
        tone: "text-muted-foreground",
        body: (
          <>
            Left alliance <EntityLink kind="alliance" id={e.allianceId} name={e.name} size={16} />
          </>
        ),
      };
    case "mass_exodus":
      return {
        icon: <ArrowUpRightIcon className="size-3.5" />,
        tone: "text-[var(--series-2)]",
        body: (
          <>
            <span className="font-medium">Mass exodus:</span> {e.count} members left for{" "}
            <EntityLink kind="corporation" id={e.otherCorpId} name={e.otherName} size={16} />
            {e.end - e.t > 3600 && <span className="text-muted-foreground"> (until {fmtDate(e.end)})</span>}
          </>
        ),
      };
    case "mass_join":
      return {
        icon: <ArrowDownRightIcon className="size-3.5" />,
        tone: "text-[var(--series-1)]",
        body: (
          <>
            <span className="font-medium">Mass join:</span> {e.count} members arrived from{" "}
            <EntityLink kind="corporation" id={e.otherCorpId} name={e.otherName} size={16} />
          </>
        ),
      };
    case "change":
      return {
        icon: e.field === "ceo_id" ? <UsersIcon className="size-3.5" /> : <PencilIcon className="size-3.5" />,
        tone: "text-muted-foreground",
        body:
          e.field === "ceo_id" ? (
            <>
              New CEO <EntityLink kind="character" id={Number(e.newValue)} name={e.newName} size={16} />
              <span className="text-muted-foreground">
                {" "}
                (was {e.oldName ?? (e.oldValue ? `#${e.oldValue}` : "unknown")})
              </span>
            </>
          ) : e.field === "tax_rate" ? (
            <>
              Tax rate {e.oldValue ? `${(Number(e.oldValue) * 100).toFixed(1)}%` : "?"} →{" "}
              {e.newValue ? `${(Number(e.newValue) * 100).toFixed(1)}%` : "?"}
            </>
          ) : (
            <>
              {FIELD[e.field] ?? e.field}: <span className="text-muted-foreground">{e.oldValue ?? "–"}</span>{" "}
              → <span className="font-medium">{e.newValue ?? "–"}</span>
            </>
          ),
      };
  }
}

/** Vertical event feed for corporation timelines (alliances, mass moves, leadership, renames). */
export function CorpEventsFeed({ events }: { events: CorpTimelineEvent[] }) {
  if (events.length === 0)
    return (
      <EmptyState title="No events recorded yet">
        Alliance moves, leadership changes, renames and mass movements appear here as they are detected.
      </EmptyState>
    );
  return (
    <ol className="relative space-y-4 pl-8">
      {events.map((e) => {
        const d = describe(e);
        return (
          <li
            key={`${e.type}-${e.t}-${"allianceId" in e ? e.allianceId : "otherCorpId" in e ? e.otherCorpId : "field" in e ? e.field : ""}`}
            className="relative"
          >
            <span
              className={`absolute top-0.5 -left-[33px] grid size-5 place-items-center rounded-full border bg-card ${d.tone}`}
            >
              {d.icon}
            </span>
            <div className="text-xs text-muted-foreground">
              {fmtDate(e.t)} · <TimeAgo ts={e.t} />
            </div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm">{d.body}</div>
          </li>
        );
      })}
    </ol>
  );
}
