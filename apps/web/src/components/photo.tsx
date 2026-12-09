import Image from "next/image";
import type { CSSProperties } from "react";

const render = (typeId: number) => `https://images.evetech.net/types/${typeId}/render?size=1024`;

/**
 * A ship or station render as a photograph tile, dimmed so the bright nebula backdrops sit back.
 * Photographs are decoration: hidden below the md breakpoint and lazy, so phones never fetch them.
 * `priority` only raises the fetch priority. No preload link: React would carry it in the payload
 * of every page that links here (prefetch), where the browser fetches the render for nothing.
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
        fetchPriority={priority ? "high" : "auto"}
        sizes={sizes}
        className="drift object-cover brightness-[0.55] saturate-[0.85]"
      />
      <figcaption className="absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-background px-2 py-1 text-sm">
        {caption} · EVE image server
      </figcaption>
    </figure>
  );
}
