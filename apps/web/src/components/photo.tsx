"use client";

import Image from "next/image";
import { type CSSProperties, useEffect, useState } from "react";
import type { Ship, ShipPool } from "@/lib/ships";

const render = (typeId: number) => `https://images.evetech.net/types/${typeId}/render?size=1024`;

/** "Nyx supercarrier", but "Capsule", not "Capsule capsule". */
const caption = (ship: Ship, kind: string) =>
  ship.name.toLowerCase().includes(kind) ? ship.name : `${ship.name} ${kind}`;

/**
 * A ship render as a photograph tile, dimmed so the bright nebula backdrops sit back: one ship of
 * the pool, picked at random on each visit. The pick happens in the browser, after hydration, so
 * cached pages stay the same for everyone and the tile shows black until then.
 * Photographs are decoration: hidden below the md breakpoint and lazy, so phones never fetch them.
 * `priority` only raises the fetch priority. No preload link: React would carry it in the payload
 * of every page that links here (prefetch), where the browser fetches the render for nothing.
 */
export function Photo({
  pool,
  className,
  priority = false,
  index,
  sizes = "(min-width: 1024px) 50vw, 100vw",
}: {
  pool: ShipPool;
  className?: string;
  priority?: boolean;
  /** Stagger slot for the `rise` entrance. */
  index: number;
  sizes?: string;
}) {
  const [ship, setShip] = useState<Ship | null>(null);
  useEffect(() => {
    setShip(pool.ships[Math.floor(Math.random() * pool.ships.length)] ?? null);
  }, [pool]);
  const name = ship ? caption(ship, pool.kind) : null;
  return (
    <figure
      className={`rise relative overflow-hidden rounded-lg bg-black max-md:hidden ${className ?? ""}`}
      style={{ "--i": index } as CSSProperties}
    >
      {ship && name && (
        <>
          <Image
            unoptimized
            src={render(ship.typeId)}
            alt={name}
            fill
            loading="lazy"
            fetchPriority={priority ? "high" : "auto"}
            sizes={sizes}
            className="drift object-cover brightness-[0.55] saturate-[0.85]"
          />
          <figcaption className="absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-background px-2 py-1 text-sm">
            {name} · EVE image server
          </figcaption>
        </>
      )}
    </figure>
  );
}
