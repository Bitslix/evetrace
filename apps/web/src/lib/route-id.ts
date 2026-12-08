import "server-only";
import { guessEntityType } from "@evetrace/shared";
import { notFound, redirect } from "next/navigation";
import { idByName, type Kind } from "./data/db";

/**
 * `/character/90238227` → 90238227. Names (`/character/Some%20Pilot`, as linked by the original EVE Who/zkill
 * tooling) are resolved via the search index and redirected to the canonical id URL.
 */
export function resolveIdParam(kind: Kind, raw: string): number {
  const s = decodeURIComponent(raw).trim();
  if (/^\d+$/.test(s)) {
    const id = Number(s);
    if (id < 10_000 || id > 2_147_483_647) notFound();
    return id;
  }
  const id = idByName(kind, s.replace(/[+_]/g, " "));
  if (id) redirect(`/${kind}/${id}`);
  notFound();
}

/** Only ask the worker to fetch ids that can plausibly be of this kind. */
export function plausibleId(kind: Kind, id: number): boolean {
  const g = guessEntityType(id);
  // Characters created before ~2010 have ids outside the documented ranges.
  return g === kind || (kind === "character" && g === "unknown");
}
