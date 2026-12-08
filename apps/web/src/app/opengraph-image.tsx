import { OG_SIZE, siteOgImage } from "@/lib/og";

export const size = OG_SIZE;
export const contentType = "image/png";
export const alt = "EVETrace – background checks for EVE Online characters, corporations and alliances";

export default function Image() {
  return siteOgImage();
}
