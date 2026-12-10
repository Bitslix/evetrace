"use client";

import Image from "next/image";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { Ship, ShipPool } from "@/lib/ships";
import { startStarfield } from "./starfield";

const render = (typeId: number) => `https://images.evetech.net/types/${typeId}/render?size=1024`;

/** "Nyx supercarrier", but "Capsule", not "Capsule capsule". */
const caption = (ship: Ship, kind: string) =>
  ship.name.toLowerCase().includes(kind) ? ship.name : `${ship.name} ${kind}`;

/**
 * A ship render as a photograph tile, dimmed so the bright nebula backdrops sit back: one ship of
 * the pool, picked at random on each visit. The pick happens in the browser, after hydration, so
 * cached pages stay the same for everyone and the tile shows black until then.
 * The ship floats in front of a drifting starfield and tilts towards the pointer, the stars
 * shifting behind it by depth: a 2.5D view of the official render, the only kind Fenris Creations publishes.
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
  const figure = useRef<HTMLElement>(null);
  const ship3d = useRef<HTMLDivElement>(null);
  const stars = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    setShip(pool.ships[Math.floor(Math.random() * pool.ships.length)] ?? null);
  }, [pool]);
  useEffect(() => {
    const el = figure.current;
    const canvas = stars.current;
    if (!el || !canvas) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const field = startStarfield(canvas, still);
    if (still) return () => field.stop();
    // The tilt eases towards the pointer, one frame at a time, and rests once it got there.
    let goal = { x: 0, y: 0 };
    const now = { x: 0, y: 0 };
    let frame = 0;
    const step = () => {
      now.x += (goal.x - now.x) * 0.08;
      now.y += (goal.y - now.y) * 0.08;
      if (ship3d.current)
        ship3d.current.style.transform = `rotateY(${now.x * 7}deg) rotateX(${-now.y * 5}deg) translate3d(${now.x * 14}px, ${now.y * 10}px, 0)`;
      field.tilt(now.x, now.y);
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
      field.stop();
    };
  }, []);
  const name = ship ? caption(ship, pool.kind) : null;
  return (
    <figure
      ref={figure}
      className={`rise relative overflow-hidden rounded-lg bg-black [perspective:900px] max-md:hidden ${className ?? ""}`}
      style={{ "--i": index } as CSSProperties}
    >
      <canvas ref={stars} aria-hidden className="absolute inset-0 size-full" />
      {/* Screen blend: the render's dark backdrop gives way to the stars, the lit hull stays. */}
      <div
        ref={ship3d}
        className="absolute -inset-[4%] mix-blend-screen will-change-transform [mask-image:radial-gradient(ellipse_at_center,black_42%,transparent_82%)]"
      >
        {ship && name && (
          <Image
            unoptimized
            src={render(ship.typeId)}
            alt={name}
            fill
            loading="lazy"
            fetchPriority={priority ? "high" : "auto"}
            sizes={sizes}
            className="drift object-cover brightness-[0.6] saturate-[0.85]"
          />
        )}
      </div>
      {name && (
        <figcaption className="absolute top-2 left-2 max-w-[calc(100%-1rem)] truncate rounded-md bg-background px-2 py-1 text-sm">
          {name} · EVE image server
        </figcaption>
      )}
    </figure>
  );
}
