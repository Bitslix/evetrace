import { HistoryIcon } from "lucide-react";
import type { ReactNode } from "react";
import { EntityLink } from "@/components/entity/entity-link";
import { SecStatus } from "@/components/sec-status";
import { TimeAgo } from "@/components/time-ago";
import type { ChangeEntry } from "@/lib/data/characters";

const LABELS: Record<string, string> = {
  name: "Name",
  ticker: "Ticker",
  title: "Title",
  corporation: "Corporation",
  alliance: "Alliance",
  alliance_id: "Alliance",
  faction: "Faction",
  faction_id: "Faction",
  biomassed: "Biomassed",
  ceo_id: "CEO",
  executor_corp_id: "Executor",
  tax_rate: "Tax rate",
  war_eligible: "War eligible",
  url: "Website",
  description: "Description",
  home_station_id: "Home station",
  security_status: "Security status",
  is_closed: "Closed",
};

function Value({ field, raw, name }: { field: string; raw: string | null; name: string | null }) {
  if (raw === null || raw === "") return <span className="text-muted-foreground italic">none</span>;
  const id = Number(raw);
  switch (field) {
    case "corporation":
    case "biomassed":
    case "executor_corp_id":
      return <EntityLink kind="corporation" id={id} name={name} size={16} />;
    case "alliance":
    case "alliance_id":
      return <EntityLink kind="alliance" id={id} name={name} size={16} />;
    case "ceo_id":
      return <EntityLink kind="character" id={id} name={name} size={16} />;
    case "faction":
    case "faction_id":
      return <span>{name ?? raw}</span>;
    case "tax_rate":
      return <span className="tabular-nums">{(Number(raw) * 100).toFixed(1)}%</span>;
    case "security_status":
      return <SecStatus value={Number(raw)} />;
    case "war_eligible":
    case "is_closed":
      return <span>{raw === "1" || raw === "true" ? "yes" : "no"}</span>;
    case "description":
      return (
        <span className="line-clamp-2 text-muted-foreground">
          {raw.replace(/<[^>]+>/g, " ").slice(0, 200)}
        </span>
      );
    default:
      return <span className="break-all">{raw}</span>;
  }
}

export function ChangeLog({ changes, empty }: { changes: ChangeEntry[]; empty?: ReactNode }) {
  if (changes.length === 0)
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
        <HistoryIcon className="size-5" />
        {empty ?? "No changes recorded yet. The worker logs every change it detects from now on."}
      </div>
    );
  return (
    <ol className="relative space-y-4 pl-8">
      {changes.map((c) => (
        <li key={c.id} className="relative">
          <span className="absolute top-1.5 -left-[29px] size-2.5 rounded-full border-2 border-background bg-primary" />
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
            <TimeAgo ts={c.detected_at} />
            <span>·</span>
            <span className="font-medium text-foreground">{LABELS[c.field] ?? c.field}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm">
            {c.field === "biomassed" ? (
              <>
                <span className="text-red-700 dark:text-red-400">Character was biomassed</span>
                <span className="text-muted-foreground">(left</span>
                <Value field={c.field} raw={c.old_value} name={c.old_name} />
                <span className="text-muted-foreground">)</span>
              </>
            ) : (
              <>
                <Value field={c.field} raw={c.old_value} name={c.old_name} />
                <span className="text-muted-foreground">→</span>
                <Value field={c.field} raw={c.new_value} name={c.new_name} />
              </>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
