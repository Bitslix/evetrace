import { isMoveKind, MOVE_COPY, MOVE_KINDS } from "@/lib/move-kinds";
import { OG_SIZE, pageOgImage, siteOgImage } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "Latest movements in New Eden on EVETrace";

export function generateStaticParams() {
  return MOVE_KINDS.map((kind) => ({ kind }));
}

export default async function Image({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  if (!isMoveKind(kind)) return siteOgImage();
  return pageOgImage({ eyebrow: "Who moved", title: MOVE_COPY[kind].title, text: MOVE_COPY[kind].lede });
}
