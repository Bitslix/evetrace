"use client";

import Image from "next/image";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { Ship, ShipPool } from "@/lib/ships";
import { readSky, type Starfield, startStarfield } from "./starfield";

const render = (typeId: number, size = 1024) =>
  `https://images.evetech.net/types/${typeId}/render?size=${size}`;

/** How far the photo layer reaches past the tile, and how far it moves at full tilt (px). */
const BLEED = 0.04;
const SHIFT = { x: 14, y: 10 };

/** "Nyx supercarrier", but "Capsule", not "Capsule capsule". */
const caption = (ship: Ship, kind: string) =>
  ship.name.toLowerCase().includes(kind) ? ship.name : `${ship.name} ${kind}`;

/**
 * A ship render as a photograph tile, dimmed so the bright nebula backdrops sit back: one ship of
 * the pool, picked at random on each visit. The pick happens in the browser, after hydration, so
 * cached pages stay the same for everyone and the tile shows black until then.
 * A drifting starfield lies in the render's nebula and passes behind the hull, and the ship tilts
 * towards the pointer while the stars shift by depth: a 2.5D view of the official render, the only
 * kind Fenris Creations publishes.
 * With reduced motion the stars stand still and nothing tilts.
 * Photographs are decoration: hidden below the md breakpoint and lazy, so phones never fetch them.
 * `priority` only raises the fetch priority. No preload link: React would carry it in the payload
 * of every page that links here (prefetch), where the browser fetches the render for nothing.
 */
export function Photo({
  pool,
  className,
  priority = false,
  index,
}: {
  pool: ShipPool;
  className?: string;
  priority?: boolean;
  /** Stagger slot for the `rise` entrance. */
  index: number;
}) {
  const [ship, setShip] = useState<Ship | null>(null);
  const figure = useRef<HTMLElement>(null);
  const ship3d = useRef<HTMLDivElement>(null);
  const stars = useRef<HTMLCanvasElement>(null);
  const field = useRef<Starfield | null>(null);
  useEffect(() => {
    setShip(pool.ships[Math.floor(Math.random() * pool.ships.length)] ?? null);
  }, [pool]);
  useEffect(() => {
    const el = figure.current;
    const canvas = stars.current;
    if (!el || !canvas) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const sf = startStarfield(canvas, still, { bleed: BLEED, shift: SHIFT });
    field.current = sf;
    const stop = () => {
      sf.stop();
      field.current = null;
    };
    if (still) return stop;
    // The tilt eases towards the pointer, one frame at a time, and rests once it got there.
    let goal = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    let frame = 0;
    const step = () => {
      now.x += (goal.x - now.x) * 0.08;
      now.y += (goal.y - now.y) * 0.08;
      if (ship3d.current)
        ship3d.current.style.transform = `rotateY(${now.x * 7}deg) rotateX(${-now.y * 5}deg) translate3d(${now.x * SHIFT.x}px, ${now.y * SHIFT.y}px, 0)`;
      sf.tilt(now.x, now.y);
      frame = Math.abs(goal.x - now.x) + Math.abs(goal.y - now.y) > 0.002 ? requestAnimationFrame(step) : 0;
    };
    const aim = (x: number, y: number) => {
      goal = { x, y };
      if (!frame) frame = requestAnimationFrame(step);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const box = el.getBoundingClientRect();
      aim(((e.clientX - box.left) / box.width) * 2 - 1, ((e.clientY - box.top) / box.height) * 2 - 1);
    };
    const leave = () => aim(0, 0);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      stop();
    };
  }, []);
  // Where the nebula is, from a small copy of the render: the stars only show there.
  useEffect(() => {
    if (!ship) return;
    let live = true;
    readSky(render(ship.typeId, 128)).then((sky) => {
      if (live) field.current?.sky(sky);
    });
    return () => {
      live = false;
    };
  }, [ship]);
  const name = ship ? caption(ship, pool.kind) : null;
  return (
    <figure
      ref={figure}
      className={`rise relative overflow-hidden rounded-lg bg-black [perspective:900px] max-md:hidden ${className ?? ""}`}
      style={{ "--i": index } as CSSProperties}
    >
      {/* The render's own nebula, blurred and stretched across the tile, so the sides are sky too. */}
      {ship && (
        <Image
          unoptimized
          src={render(ship.typeId)}
          alt=""
          aria-hidden
          fill
          loading="lazy"
          className="scale-125 object-cover blur-2xl brightness-[0.6] saturate-[0.9]"
        />
      )}
      {/* The whole square render, centred; its edges fade into the blurred nebula. */}
      <div
        ref={ship3d}
        className="absolute -inset-[4%] flex items-center justify-center will-change-transform [container-type:size]"
      >
        {ship && name && (
          <Image
            unoptimized
            src={render(ship.typeId)}
            alt={name}
            width={1024}
            height={1024}
            loading="lazy"
            fetchPriority={priority ? "high" : "auto"}
            className="drift size-[min(100cqw,100cqh)] max-w-none object-cover brightness-[0.72] saturate-[0.9] [mask-composite:intersect] [mask-image:linear-gradient(to_right,transparent,black_24%,black_76%,transparent),linear-gradient(to_bottom,transparent,black_10%,black_90%,transparent)]"
          />
        )}
      </div>
      <canvas ref={stars} aria-hidden className="pointer-events-none absolute inset-0 size-full" />
      {name && (
        <figcaption className="absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-background px-2 py-1 text-sm">
          {name} · EVE image server
        </figcaption>
      )}
    </figure>
  );
}
