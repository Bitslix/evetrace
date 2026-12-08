import { allianceLogoUrl, corpLogoUrl, portraitUrl } from "@evetrace/shared";
import Image from "next/image";
import { cn } from "@/lib/utils";

export type EntityKind = "character" | "corporation" | "alliance";

/** Image server sizes are fixed steps; fetch at 2× the display size for crisp HiDPI rendering. */
function src(kind: EntityKind, id: number, size: number): string {
  const want = size * 2;
  if (kind === "character") {
    const s = ([32, 64, 128, 256, 512] as const).find((x) => x >= want) ?? 512;
    return portraitUrl(id, s);
  }
  if (kind === "corporation") {
    const s = ([32, 64, 128, 256] as const).find((x) => x >= want) ?? 256;
    return corpLogoUrl(id, s);
  }
  const s = ([32, 64, 128] as const).find((x) => x >= want) ?? 128;
  return allianceLogoUrl(id, s);
}

export function EntityImage({
  kind,
  id,
  size = 32,
  alt = "",
  className,
  eager = false,
}: {
  kind: EntityKind;
  id: number;
  size?: number;
  alt?: string;
  className?: string;
  /** Above-the-fold hero images. */
  eager?: boolean;
}) {
  return (
    <Image
      unoptimized
      loading={eager ? "eager" : "lazy"}
      src={src(kind, id, size)}
      alt={alt}
      width={size}
      height={size}
      className={cn(
        "shrink-0 bg-muted object-cover",
        kind === "character" ? "rounded-md" : "rounded-sm",
        className,
      )}
    />
  );
}
