import { guessEntityType } from "@evetrace/shared";
import { type NextRequest, NextResponse } from "next/server";
import { entityExists, idByName, type Kind } from "@/lib/data/lookup";
import { isMoveKind } from "@/lib/move-kinds";

const KINDS: Record<string, Kind> = {
  character: "character",
  pilot: "character",
  corporation: "corporation",
  alliance: "alliance",
};
const MAX_ID = 2_147_483_647;

/** Rendered by app/not-found.tsx with a real 404 status (no route matches this path). */
const notFound = (req: NextRequest) =>
  NextResponse.rewrite(new URL("/_entity-not-found", req.url), { status: 404 });

/**
 * Canonical entity URLs before rendering, so status codes are right (pages stream inside
 * Suspense, where redirect()/notFound() can no longer change the status):
 * - `/character/Some%20Name`, `/pilot/Name` → 308 to `/character/<id>`
 * - ids of another entity type (`/character/98000001`) → 308 to the right page
 * - ids that cannot exist → 404
 */
export function proxy(req: NextRequest) {
  const [, segment, raw] = req.nextUrl.pathname.split("/");
  // /moves/<list> streams inside Suspense too; an unknown list is answered here with a real 404.
  if (segment === "moves") return raw && isMoveKind(raw) ? NextResponse.next() : notFound(req);
  const kind = segment ? KINDS[segment] : undefined;
  if (!kind || !raw) return NextResponse.next();

  let value: string;
  try {
    value = decodeURIComponent(raw).trim();
  } catch {
    return notFound(req);
  }

  if (/^\d+$/.test(value)) {
    const id = Number(value);
    if (id < 10_000 || id > MAX_ID) return notFound(req);
    if (segment === "pilot") return NextResponse.redirect(new URL(`/character/${id}`, req.url), 308);
    if (entityExists(kind, id)) return NextResponse.next();
    const guess = guessEntityType(id);
    if (guess === kind || (guess === "unknown" && kind === "character")) return NextResponse.next();
    if (guess !== "unknown") return NextResponse.redirect(new URL(`/${guess}/${id}`, req.url), 308);
    return notFound(req);
  }

  const id = idByName(kind, value.replace(/[+_]/g, " "));
  return id ? NextResponse.redirect(new URL(`/${kind}/${id}`, req.url), 308) : notFound(req);
}

export const config = {
  matcher: ["/character/:id", "/pilot/:id", "/corporation/:id", "/alliance/:id", "/moves/:kind"],
};
