/** Formatting helpers. All timestamps in the data layer are unix seconds. */

const num = new Intl.NumberFormat("en-US");
const dateFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dateTimeFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const rel = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export const fmtNum = (n: number | null | undefined) => (n === null || n === undefined ? "–" : num.format(n));

export const fmtDate = (s: number | null | undefined) => (s ? dateFmt.format(new Date(s * 1000)) : "–");

/** "2020-08" → "Aug 2020", the month keys zKillboard's stats come in. */
export const fmtMonth = (m: string | null | undefined) => {
  if (!m) return "–";
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y ?? 2000, (mo ?? 1) - 1, 1)).toLocaleString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
};

export const fmtDateTime = (s: number | null | undefined) =>
  s ? `${dateTimeFmt.format(new Date(s * 1000)).replace(",", "")} UTC` : "–";

export function fmtDelta(n: number | null | undefined): string {
  if (!n) return "±0";
  return n > 0 ? `+${num.format(n)}` : num.format(n);
}

/** "2y 3m", "5m 12d", "3d", "<1d" */
export function fmtDuration(seconds: number): string {
  const days = Math.floor(seconds / 86_400);
  if (days < 1) return "<1d";
  const y = Math.floor(days / 365);
  const m = Math.floor((days % 365) / 30);
  const d = days - y * 365 - m * 30;
  if (y) return m ? `${y}y ${m}m` : `${y}y`;
  if (m) return d ? `${m}m ${d}d` : `${m}m`;
  return `${d}d`;
}

export function fmtRelative(s: number | null | undefined, now = Date.now() / 1000): string {
  if (!s) return "–";
  const diff = s - now;
  const abs = Math.abs(diff);
  if (abs < 3600) return rel.format(Math.round(diff / 60), "minute");
  if (abs < 86_400) return rel.format(Math.round(diff / 3600), "hour");
  if (abs < 30 * 86_400) return rel.format(Math.round(diff / 86_400), "day");
  if (abs < 365 * 86_400) return rel.format(Math.round(diff / (30 * 86_400)), "month");
  return rel.format(Math.round(diff / (365 * 86_400)), "year");
}

export function fmtIsk(v: number | null | undefined): string {
  if (!v) return "0";
  const units: [number, string][] = [
    [1e12, "t"],
    [1e9, "b"],
    [1e6, "m"],
    [1e3, "k"],
  ];
  for (const [base, suffix] of units) if (Math.abs(v) >= base) return `${(v / base).toFixed(2)}${suffix}`;
  return v.toFixed(0);
}

export const fmtSec = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toFixed(1));

/** Step 0–10 on EVE's security colour ramp (`--sec-00` red … `--sec-10` cyan). */
export function secStep(
  v: number | null | undefined,
  range: "character" | "system" = "character",
): number | null {
  if (v === null || v === undefined || Number.isNaN(v)) return null;
  const t = range === "system" ? v : (v + 10) / 20;
  return Math.round(Math.min(1, Math.max(0, t)) * 10);
}
