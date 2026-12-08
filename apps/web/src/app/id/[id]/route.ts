import { guessEntityType } from "@evetrace/shared";
import { redirect } from "next/navigation";
import { get } from "@/lib/data/db";

/** /id/{n}: jump to whatever entity the id belongs to (used by the ⌘K "open id" action). */
export async function GET(_req: Request, ctx: RouteContext<"/id/[id]">) {
  const { id } = await ctx.params;
  if (!/^\d{1,10}$/.test(id)) return new Response("Not found", { status: 404 });
  const known = get<{ kind: string }>(
    `select 'character' kind from characters where id = ?
     union all select 'corporation' from corporations where id = ?
     union all select 'alliance' from alliances where id = ? limit 1`,
    Number(id),
    Number(id),
    Number(id),
  );
  const kind = known?.kind ?? guessEntityType(Number(id));
  if (kind === "unknown") return new Response("Unknown id", { status: 404 });
  redirect(`/${kind}/${id}`);
}
