import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { allianceLogoUrl, corpLogoUrl, portraitUrl } from "@evetrace/shared";
import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import type { Kind } from "./data/db";
import { fmtNum } from "./format";

/** 1200×630 (1.91:1): the size Discord, X, Facebook, LinkedIn and WhatsApp all crop least. */
export const OG_SIZE = { width: 1200, height: 630 };

const BG = "#090b0f";
const CARD = "#12161c";
const BORDER = "#232a35";
const FG = "#e9ecf1";
const MUTED = "#a2aab7";
const ACCENT = "#f2a43a";
/** The footer wordmark's blocks: New Eden's security ramp, high-sec to null-sec. */
/** Satori lays out a fragment's children in a row; every card body is an explicit column. */
const COLUMN = { display: "flex", flexDirection: "column", flex: 1 } as const;
const RAMP = ["#2fefef", "#48f0c0", "#00ef47", "#8fef2f", "#efef00", "#d77700", "#f04800", "#f00000"];

/**
 * Jost, the site's typeface (SIL Open Font License, from Google Fonts), as static TTF files:
 * Satori cannot read woff2 or variable fonts. Read once per server process.
 */
let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 700; style: "normal" }[]> | null = null;
function loadFonts() {
  fonts ??= Promise.all(
    (["Regular", "Bold"] as const).map(async (w) => ({
      name: "Jost",
      data: await readFile(join(process.cwd(), "src/assets/fonts", `Jost-${w}.ttf`)),
      weight: w === "Bold" ? (700 as const) : (400 as const),
      style: "normal" as const,
    })),
  );
  return fonts;
}

async function render(children: ReactNode, strip = true): Promise<ImageResponse> {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: BG,
        color: FG,
        fontFamily: "Jost",
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", flex: 1, padding: "56px 64px 40px" }}>
        {children}
      </div>
      {/* The security ramp as a closing strip: recognisable as EvETrace even as a thumbnail. */}
      {strip && (
        <div style={{ display: "flex", height: 14 }}>
          {RAMP.map((c) => (
            <div key={c} style={{ flex: 1, background: c }} />
          ))}
        </div>
      )}
    </div>,
    { ...OG_SIZE, fonts: await loadFonts() },
  );
}

function Wordmark({ size = 30 }: { size?: number }) {
  return (
    <div style={{ display: "flex", fontSize: size, fontWeight: 700, letterSpacing: 1 }}>
      <span>EVE</span>
      <span style={{ color: ACCENT }}>TRACE</span>
    </div>
  );
}

function Footer({ right }: { right?: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 28 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        <Wordmark />
        <span style={{ fontSize: 24, color: MUTED }}>background checks for New Eden</span>
      </div>
      <div style={{ display: "flex", fontSize: 24, color: MUTED }}>{right ?? "evetrace.app"}</div>
    </div>
  );
}

function image(kind: Kind, id: number): string {
  if (kind === "character") return portraitUrl(id, 512);
  if (kind === "corporation") return corpLogoUrl(id, 256);
  return allianceLogoUrl(id, 128);
}

export interface OgCard {
  kind: Kind;
  id: number;
  title: string;
  ticker?: string | null;
  lines: (string | null | undefined)[];
  stats: { label: string; value: string }[];
  strike?: boolean;
}

/** Social card for entity pages: picture, name, affiliation, four key figures. */
export function entityOgImage(card: OgCard): Promise<ImageResponse> {
  const label =
    card.kind === "character" ? "Character" : card.kind === "corporation" ? "Corporation" : "Alliance";
  const long = card.title.length + (card.ticker ? card.ticker.length + 3 : 0);
  return render(
    <div style={COLUMN}>
      <div style={{ display: "flex", alignItems: "center", gap: 48 }}>
        {/* biome-ignore lint/performance/noImgElement: rendered by Satori, not the browser */}
        <img
          src={image(card.kind, card.id)}
          width={230}
          height={230}
          alt=""
          style={{ borderRadius: 20, border: `2px solid ${BORDER}`, background: CARD }}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 10, flex: 1, minWidth: 0 }}>
          <div
            style={{
              display: "flex",
              color: ACCENT,
              fontSize: 26,
              letterSpacing: 5,
              textTransform: "uppercase",
            }}
          >
            {label}
          </div>
          <div style={{ display: "flex", alignItems: "baseline", flexWrap: "wrap", columnGap: 18 }}>
            <div
              style={{
                display: "flex",
                fontSize: long > 26 ? 56 : long > 18 ? 68 : 80,
                fontWeight: 700,
                lineHeight: 1.05,
                textTransform: "uppercase",
                textDecoration: card.strike ? "line-through" : "none",
              }}
            >
              {card.title}
            </div>
            {card.ticker && (
              <div style={{ display: "flex", fontSize: 36, color: MUTED }}>{`[${card.ticker}]`}</div>
            )}
          </div>
          {card.lines.filter(Boolean).map((l) => (
            <div key={l} style={{ display: "flex", fontSize: 30, color: MUTED }}>
              {l}
            </div>
          ))}
        </div>
      </div>
      <div style={{ display: "flex", gap: 20, marginTop: "auto" }}>
        {card.stats.slice(0, 4).map((s) => (
          <div
            key={s.label}
            style={{
              display: "flex",
              flexDirection: "column",
              flex: 1,
              padding: "18px 24px",
              borderRadius: 14,
              background: CARD,
            }}
          >
            <div style={{ display: "flex", fontSize: 22, color: MUTED }}>{s.label}</div>
            <div style={{ display: "flex", fontSize: 38, fontWeight: 700 }}>{s.value}</div>
          </div>
        ))}
      </div>
      <Footer right={`#${card.id}`} />
    </div>,
  );
}

/** Social card for list and tool pages: a heading and one line on what the page shows. */
export function pageOgImage({ eyebrow, title, text }: { eyebrow: string; title: string; text: string }) {
  return render(
    <div style={COLUMN}>
      <div
        style={{ display: "flex", color: ACCENT, fontSize: 28, letterSpacing: 5, textTransform: "uppercase" }}
      >
        {eyebrow}
      </div>
      <div
        style={{
          display: "flex",
          marginTop: 16,
          fontSize: title.length > 24 ? 84 : 104,
          fontWeight: 700,
          lineHeight: 1,
          textTransform: "uppercase",
        }}
      >
        {title}
      </div>
      <div
        style={{ display: "flex", marginTop: 28, fontSize: 36, color: MUTED, lineHeight: 1.3, maxWidth: 980 }}
      >
        {text}
      </div>
      <div style={{ display: "flex", marginTop: "auto" }} />
      <Footer />
    </div>,
  );
}

/** Default card for the home page and anything without its own: the block wordmark from the footer. */
export function siteOgImage() {
  const heights = [100, 78, 90, 64, 86, 72, 82, 68];
  return render(
    <div style={COLUMN}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 8, height: 300 }}>
        {"EVETRACE".split("").map((letter, i) => (
          <div
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed sequence
            key={i}
            style={{
              display: "flex",
              flex: 1,
              height: `${heights[i]}%`,
              alignItems: "flex-end",
              justifyContent: "center",
              borderRadius: 14,
              background: RAMP[i],
              color: BG,
              fontSize: 120,
              fontWeight: 700,
              lineHeight: 1,
              paddingBottom: 10,
            }}
          >
            {letter}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", marginTop: 36, fontSize: 44, fontWeight: 700 }}>
        Background checks for New Eden
      </div>
      <div style={{ display: "flex", marginTop: 10, fontSize: 30, color: MUTED }}>
        Characters, corporations and alliances: histories, activity and possible alts.
      </div>
    </div>,
    false,
  );
}

export const n = (v: number | null | undefined) => (v === null || v === undefined ? "–" : fmtNum(v));
