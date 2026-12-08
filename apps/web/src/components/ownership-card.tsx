import { InfoIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { Ownership } from "@/lib/data/ownership";
import { fmtDate, fmtRelative } from "@/lib/format";

export const OWNERSHIP_LABEL = {
  likely: "Likely changed hands",
  possible: "Possibly changed hands",
  none: "No public sign of a transfer",
} as const;

/** Always shown with any transfer hint: nothing public proves a character transfer. */
export function OwnershipDisclaimer({ checkedAt, now }: { checkedAt: number | null; now: number }) {
  return (
    <p className="flex gap-2 rounded-md bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200">
      <InfoIcon className="mt-0.5 size-4 shrink-0" />
      <span>
        <strong>Indication, not proof.</strong> ESI does not publish character transfers. This combines
        threads in the official forum's Character Bazaar – which can be outdated, incomplete or never lead to
        a sale – with killmail and corporation patterns. Private transfers leave no public trace, so “no sign”
        does not mean “never sold”. Forum last checked {checkedAt ? fmtRelative(checkedAt, now) : "never"}.
      </span>
    </p>
  );
}

export function OwnershipCard({ data, now }: { data: Ownership; now: number }) {
  return (
    <Card data-ui="ownership">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          Ownership
          <Badge
            variant="outline"
            className={
              data.verdict === "none"
                ? "text-muted-foreground"
                : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
            }
          >
            {OWNERSHIP_LABEL[data.verdict]}
          </Badge>
        </CardTitle>
        <CardDescription>Signs that the character was sold to another player.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <OwnershipDisclaimer checkedAt={data.forumCheckedAt} now={now} />
        {data.signals.length > 0 && (
          <ul className="space-y-2 text-sm">
            {data.signals.map((s) => (
              <li key={s.key} className="flex gap-3">
                <span
                  className={`mt-1.5 size-2 shrink-0 rounded-full ${s.strength === "strong" ? "bg-amber-500" : "bg-muted-foreground/50"}`}
                />
                <span>
                  <span className="font-medium">{s.label}</span>
                  <span className="text-muted-foreground"> – {s.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {data.listings.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Character Bazaar threads by this character</p>
            <ul className="divide-y rounded-md border text-sm">
              {data.listings.map((l) => (
                <li key={l.topicId} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 truncate underline-offset-2 hover:underline"
                  >
                    {l.title}
                  </a>
                  {l.sold && (
                    <Badge variant="outline" className="bg-amber-500/15 text-amber-800 dark:text-amber-300">
                      sold?
                    </Badge>
                  )}
                  {l.closed && (
                    <Badge variant="outline" className="text-muted-foreground">
                      closed
                    </Badge>
                  )}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    posted {fmtDate(l.createdAt)}
                    {l.lastPostedAt && l.lastPostedAt !== l.createdAt
                      ? ` · last reply ${fmtDate(l.lastPostedAt)}`
                      : ""}{" "}
                    · {l.posts} post{l.posts === 1 ? "" : "s"}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
