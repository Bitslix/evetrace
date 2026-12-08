import { getAlliancePage } from "@/lib/data/alliances";
import { fmtDate } from "@/lib/format";
import { entityOgImage, n, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Alliance summary on EvETrace";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const data = Number.isSafeInteger(id) ? await getAlliancePage(id) : null;
  if (!data) return entityOgImage({ kind: "alliance", id, title: `Alliance ${id}`, lines: [], stats: [] });
  const { info } = data;
  return entityOgImage({
    kind: "alliance",
    id,
    title: info.name ?? `#${id}`,
    ticker: info.ticker,
    strike: Boolean(info.is_closed),
    lines: [info.executor_name && `Executor ${info.executor_name}`, info.faction_name],
    stats: [
      { label: "Members", value: n(info.member_count) },
      { label: "Corporations", value: n(info.corp_count) },
      { label: "Δ 30 days", value: `${info.delta_30d > 0 ? "+" : ""}${n(info.delta_30d)}` },
      { label: "Founded", value: fmtDate(info.date_founded) },
    ],
  });
}
