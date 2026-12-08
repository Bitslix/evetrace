import { getCorporationPage } from "@/lib/data/corporations";
import { fmtDate, fmtSec } from "@/lib/format";
import { entityOgImage, n, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Corporation summary on EvETrace";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const data = Number.isSafeInteger(id) ? await getCorporationPage(id) : null;
  if (!data)
    return entityOgImage({ kind: "corporation", id, title: `Corporation ${id}`, lines: [], stats: [] });
  const { info } = data;
  return entityOgImage({
    kind: "corporation",
    id,
    title: info.name ?? `#${id}`,
    ticker: info.ticker,
    strike: Boolean(info.is_closed),
    lines: [
      info.alli_name ?? (info.is_npc ? "NPC corporation" : "No alliance"),
      info.ceo_name && `CEO ${info.ceo_name}`,
    ],
    stats: [
      { label: "Members", value: n(info.member_count_esi ?? info.member_count_tracked) },
      { label: "Δ 30 days", value: `${info.delta_30d > 0 ? "+" : ""}${n(info.delta_30d)}` },
      { label: "Founded", value: fmtDate(info.date_founded) },
      { label: "Avg sec", value: fmtSec(info.avg_sec_status) },
    ],
  });
}
