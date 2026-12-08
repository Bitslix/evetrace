import { OG_SIZE, pageOgImage } from "@/lib/og";
import { PAGE_COPY } from "@/lib/page-copy";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = `${PAGE_COPY.compare.title} on EVETrace`;

export default function Image() {
  return pageOgImage(PAGE_COPY.compare);
}
