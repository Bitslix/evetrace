/**
 * A slowly drifting starfield on a canvas, the skybox behind the ship photographs: three layers of
 * stars at different depths, so they shift against each other when the view tilts. Drawn only while
 * the canvas is on screen and the tab is visible; with reduced motion it is drawn once and stays.
 */

interface Star {
  x: number;
  y: number;
  r: number;
  a: number;
  /** Twinkle phase and speed. */
  p: number;
  s: number;
}

/** Depth per layer: how far its stars move with the tilt, and how fast they drift. */
const LAYERS = [0.25, 0.55, 1] as const;
/** One star per this many square pixels (CSS), across all layers. */
const DENSITY = 1500;
const DRIFT = 4; // px per second at depth 1

export interface Starfield {
  /** The tilt, -1..1 on both axes; the layers follow it by their depth. */
  tilt(x: number, y: number): void;
  stop(): void;
}

export function startStarfield(canvas: HTMLCanvasElement, still: boolean): Starfield {
  const ctx = canvas.getContext("2d");
  let layers: Star[][] = [];
  let w = 0;
  let h = 0;
  let tx = 0;
  let ty = 0;
  let frame = 0;
  let visible = false;
  let last = 0;
  let t = 0;

  const seed = () => {
    const n = Math.round((w * h) / DENSITY);
    layers = LAYERS.map((depth) =>
      Array.from({ length: Math.round(n / LAYERS.length) }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: (0.45 + Math.random() * 0.85) * (0.6 + depth * 0.7),
        a: 0.5 + Math.random() * 0.5,
        p: Math.random() * Math.PI * 2,
        s: 0.4 + Math.random() * 1.4,
      })),
    );
  };

  const draw = () => {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    // A faint glow off-centre, so the backdrop is deep space rather than flat black.
    const g = ctx.createRadialGradient(w * 0.7, h * 0.3, 0, w * 0.7, h * 0.3, Math.max(w, h) * 0.8);
    g.addColorStop(0, "rgba(70, 90, 140, 0.22)");
    g.addColorStop(0.5, "rgba(30, 30, 70, 0.12)");
    g.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    LAYERS.forEach((depth, i) => {
      const ox = -tx * 18 * depth - t * DRIFT * depth;
      const oy = -ty * 12 * depth;
      for (const s of layers[i] ?? []) {
        const x = (((s.x + ox) % w) + w) % w;
        const y = (((s.y + oy) % h) + h) % h;
        const a = still ? s.a : s.a * (0.65 + 0.35 * Math.sin(s.p + t * s.s));
        ctx.globalAlpha = a;
        ctx.fillStyle = depth === 1 ? "#dfe8ff" : "#a9b8e0";
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    });
    ctx.globalAlpha = 1;
  };

  const loop = (now: number) => {
    frame = 0;
    if (!visible || document.hidden) return;
    t += Math.min(0.1, (now - (last || now)) / 1000);
    last = now;
    draw();
    frame = requestAnimationFrame(loop);
  };
  const run = () => {
    if (still) return draw();
    if (!frame && visible && !document.hidden) {
      last = 0;
      frame = requestAnimationFrame(loop);
    }
  };

  const resize = () => {
    const box = canvas.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = box.width;
    h = box.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    seed();
    draw();
  };

  const sized = new ResizeObserver(resize);
  sized.observe(canvas);
  const seen = new IntersectionObserver(([e]) => {
    visible = Boolean(e?.isIntersecting);
    run();
  });
  seen.observe(canvas);
  const onVisibility = () => run();
  document.addEventListener("visibilitychange", onVisibility);

  return {
    tilt(x, y) {
      tx = x;
      ty = y;
      if (still) draw();
    },
    stop() {
      cancelAnimationFrame(frame);
      sized.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
