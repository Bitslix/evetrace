import Image from "next/image";
import type { CSSProperties } from "react";
import { preload } from "react-dom";

const render = (typeId: number) => `https://images.evetech.net/types/${typeId}/render?size=1024`;

/** Photographs are decoration: phones skip them entirely (not shown, not downloaded). */
const SHOWN_FROM = "(min-width: 48rem)";

/**
 * A ship or station render as a photograph tile, dimmed so the bright nebula backdrops sit back.
 * Hidden below the md breakpoint. The image is lazy, so a hidden one is never fetched; `priority`
 * preloads it only for screens that show it.
 */
export function Photo({
  typeId,
  alt,
  caption,
  className,
  priority = false,
  index,
  sizes = "(min-width: 1024px) 50vw, 100vw",
}: {
  typeId: number;
  alt: string;
  caption: string;
  className?: string;
  priority?: boolean;
  /** Stagger slot for the `rise` entrance. */
  index: number;
  sizes?: string;
}) {
  const src = render(typeId);
  if (priority) preload(src, { as: "image", fetchPriority: "high", media: SHOWN_FROM });
  return (
    <figure
      className={`rise relative overflow-hidden rounded-lg bg-black max-md:hidden ${className ?? ""}`}
      style={{ "--i": index } as CSSProperties}
    >
      <Image
        unoptimized
        src={src}
        alt={alt}
        fill
        loading="lazy"
        sizes={sizes}
        className="drift object-cover brightness-[0.55] saturate-[0.85]"
      />
      <figcaption className="absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-background px-2 py-1 text-sm">
        {caption} · EVE image server
      </figcaption>
    </figure>
  );
}
