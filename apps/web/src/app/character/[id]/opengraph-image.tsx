import { getCharacterPage } from "@/lib/data/characters";
import { fmtDate, fmtSec } from "@/lib/format";
import { entityOgImage, n, OG_SIZE } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Character summary on EVETrace";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const data = Number.isSafeInteger(id) ? await getCharacterPage(id) : null;
  if (!data) return entityOgImage({ kind: "character", id, title: `Character ${id}`, lines: [], stats: [] });
  const { info, history, totals } = data;
  return entityOgImage({
    kind: "character",
    id,
    title: info.name ?? `#${id}`,
    strike: Boolean(info.is_biomassed),
    lines: [
      [info.corp_name, info.corp_ticker && `[${info.corp_ticker}]`].filter(Boolean).join(" "),
      info.alli_name,
    ],
    stats: [
      { label: "Born", value: fmtDate(info.birthday) },
      { label: "Security", value: fmtSec(info.security_status) },
      { label: "Corporations", value: n(new Set(history.map((h) => h.corporation_id)).size) },
      { label: "Kills / losses", value: `${n(totals.kills)} / ${n(totals.losses)}` },
    ],
  });
}
