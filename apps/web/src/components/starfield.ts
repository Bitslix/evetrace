/**
 * A slowly drifting starfield on a canvas over a ship photograph: three layers of stars at different
 * depths, so they shift against each other when the view tilts. The renders come with a cloudy
 * nebula behind a dark hull, so the stars only show where the nebula is ({@link Sky}) and pass
 * behind the ship. Drawn only while the canvas is on screen and the tab is visible; with reduced
 * motion it is drawn once and stays.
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

/**
 * Where the render shows sky: a weight per cell of a square grid over the render, 0 on the hull
 * (and a little around it), 1 in open nebula.
 */
export interface Sky {
  size: number;
  weights: Float32Array;
}

/** Depth per layer: how far its stars move with the tilt, and how fast they drift. */
const LAYERS = [0.25, 0.55, 1] as const;
/** One star per this many square pixels (CSS), across all layers. */
const DENSITY = 1500;
const DRIFT = 4; // px per second at depth 1
/** How far the stars stay back: their brightness at full sky weight. */
const BACKGROUND = 0.75;

export interface Starfield {
  /** The tilt, -1..1 on both axes; the layers follow it by their depth. */
  tilt(x: number, y: number): void;
  /** The sky of the render now shown; null while none is (the stars then show everywhere). */
  sky(sky: Sky | null): void;
  stop(): void;
}

/**
 * Where the render lies over the canvas: the photo layer reaches `bleed` past each edge, is tilted
 * by up to `shift` px, and holds the whole square image, centred (object-fit: contain).
 */
export interface RenderPlacement {
  bleed: number;
  shift: { x: number; y: number };
}

export function startStarfield(canvas: HTMLCanvasElement, still: boolean, place: RenderPlacement): Starfield {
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
  let sky: Sky | null = null;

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

  /** Sky weight under a point of the canvas, following the render as it tilts. */
  const skyAt = (x: number, y: number): number => {
    if (!sky) return 1;
    const lw = w * (1 + 2 * place.bleed);
    const lh = h * (1 + 2 * place.bleed);
    const side = Math.min(lw, lh);
    const left = -w * place.bleed + (lw - side) / 2 + tx * place.shift.x;
    const top = -h * place.bleed + (lh - side) / 2 + ty * place.shift.y;
    const u = Math.floor(((x - left) / side) * sky.size);
    const v = Math.floor(((y - top) / side) * sky.size);
    if (u < 0 || v < 0 || u >= sky.size || v >= sky.size) return 1;
    return sky.weights[v * sky.size + u] ?? 1;
  };

  const draw = () => {
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    LAYERS.forEach((depth, i) => {
      const ox = -tx * 18 * depth - t * DRIFT * depth;
      const oy = -ty * 12 * depth;
      ctx.fillStyle = depth === 1 ? "#e4ecff" : "#b4c2e8";
      for (const s of layers[i] ?? []) {
        const x = (((s.x + ox) % w) + w) % w;
        const y = (((s.y + oy) % h) + h) % h;
        const open = skyAt(x, y);
        if (open < 0.02) continue;
        const twinkle = still ? 1 : 0.65 + 0.35 * Math.sin(s.p + t * s.s);
        ctx.globalAlpha = s.a * twinkle * open * BACKGROUND * (0.55 + 0.45 * depth);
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
    sky(next) {
      sky = next;
      draw();
    },
    stop() {
      cancelAnimationFrame(frame);
      sized.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}

const smooth = (lo: number, hi: number, x: number) => {
  const k = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return k * k * (3 - 2 * k);
};

/**
 * Brightness (0–1) up to which a render pixel is hull: the hulls are near black, the nebula behind
 * them is lighter even in its dark clouds (checked on the renders in lib/ships.ts).
 */
const HULL = 0.13;

/**
 * The sky of a render, read from a small copy of it: what is clearly lighter than a hull, with the
 * hull grown by a few cells so stars keep clear of its edges while the photo drifts. Null when the
 * image cannot be read.
 */
export async function readSky(src: string, size = 96): Promise<Sky | null> {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.decoding = "async";
  img.src = src;
  try {
    await img.decode();
  } catch {
    return null;
  }
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(img, 0, 0, size, size);
  let data: Uint8ClampedArray;
  try {
    data = g.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }
  const n = size * size;
  const open = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const l =
      (0.2126 * (data[i * 4] ?? 0) + 0.7152 * (data[i * 4 + 1] ?? 0) + 0.0722 * (data[i * 4 + 2] ?? 0)) / 255;
    open[i] = smooth(HULL, HULL + 0.09, l);
  }
  // Grow the hull: each cell takes the least sky within two cells.
  const weights = new Float32Array(n);
  const r = 2;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let m = 1;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy >= 0 && xx >= 0 && yy < size && xx < size) m = Math.min(m, open[yy * size + xx] ?? 1);
        }
      weights[y * size + x] = m;
    }
  return { size, weights };
}
