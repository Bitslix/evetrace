import { LoaderCircleIcon } from "lucide-react";
import { AutoRefresh } from "@/components/auto-refresh";
import { Card, CardContent } from "@/components/ui/card";
import type { EntityKind } from "./entity/entity-image";
import { EntityImage } from "./entity/entity-image";

/** Shown while the worker fetches an entity we have never seen before. */
export function PendingEntity({ kind, id }: { kind: EntityKind; id: number }) {
  return (
    <Card>
      <CardContent className="flex items-center gap-5 py-6">
        <EntityImage kind={kind} id={id} size={72} />
        <div className="space-y-1">
          <div className="flex items-center gap-2 font-medium">
            <LoaderCircleIcon className="size-4 animate-spin text-primary" />
            Fetching {kind} #{id} from ESI…
          </div>
          <p className="text-sm text-muted-foreground">
            This {kind} is not in the database yet. The worker has been asked to load it — this page refreshes
            automatically.
          </p>
        </div>
        <AutoRefresh />
      </CardContent>
    </Card>
  );
}
