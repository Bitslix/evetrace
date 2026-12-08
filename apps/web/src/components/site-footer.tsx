import Link from "next/link";
import { EntityLink } from "@/components/entity/entity-link";
import { SupportUs } from "@/components/support-us";

/** Who runs the service: the company and its in-game corporation. */
const OPERATOR = { site: "https://bitslix.com", label: "Bitslix.com", corpId: 98850534 };

/** The wordmark built from blocks in New Eden's security ramp, high-sec to null-sec. */
const BLOCKS = [
  { letter: "E", color: "var(--sec-10)", h: "100%" },
  { letter: "V", color: "var(--sec-09)", h: "78%" },
  { letter: "E", color: "var(--sec-08)", h: "90%" },
  { letter: "T", color: "var(--sec-06)", h: "64%" },
  { letter: "R", color: "var(--sec-05)", h: "86%" },
  { letter: "A", color: "var(--sec-04)", h: "72%" },
  { letter: "C", color: "var(--sec-02)", h: "82%" },
  { letter: "E", color: "var(--sec-00)", h: "68%" },
];

const COLUMNS = [
  {
    title: "Rankings",
    links: [
      { href: "/corp", label: "Corporations" },
      { href: "/alli", label: "Alliances" },
      { href: "/stats", label: "Statistics" },
    ],
  },
  {
    title: "Tools",
    links: [
      { href: "/compare", label: "Compare characters" },
      { href: "/api/character/90238227", label: "API v1" },
      { href: "/api/v2/character/90238227/alts", label: "API v2 · alts" },
    ],
  },
  {
    title: "Data",
    links: [
      { href: "https://esi.evetech.net/ui/", label: "EVE Swagger Interface" },
      { href: "https://zkillboard.com", label: "zKillboard" },
      { href: "https://forums.eveonline.com", label: "EVE Online forums" },
      { href: "https://developers.eveonline.com", label: "EVE developers" },
    ],
  },
  {
    title: "EvETrace",
    links: [{ href: "/about", label: "About" }],
    support: true,
  },
];

export function SiteFooter() {
  return (
    <footer className="mt-24 bg-card pt-10 pb-8 text-card-foreground">
      <div className="page">
        <div aria-hidden className="flex h-[22svh] items-end gap-1 sm:h-[34svh]">
          {BLOCKS.map((b, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed decorative sequence
              key={i}
              className="flex flex-1 items-end justify-center overflow-hidden rounded-[var(--radius)]"
              style={{ height: b.h, background: b.color }}
            >
              <span className="display translate-y-[0.12em] text-[clamp(2.5rem,10cqi,13rem)] text-[#090b0f]">
                {b.letter}
              </span>
            </div>
          ))}
        </div>
        <div className="mt-14 grid gap-10 md:grid-cols-12">
          <nav className="grid grid-cols-2 gap-8 sm:grid-cols-4 md:col-span-8" aria-label="Footer">
            {COLUMNS.map((c) => (
              <div key={c.title}>
                <p className="font-medium">{c.title}</p>
                <ul className="mt-3 space-y-2 text-[0.9375rem] text-muted-foreground">
                  {c.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href} className="transition-colors hover:text-foreground">
                        {l.label}
                      </Link>
                    </li>
                  ))}
                  {"support" in c && (
                    <li>
                      <SupportUs className="cursor-pointer transition-colors hover:text-foreground" />
                    </li>
                  )}
                </ul>
              </div>
            ))}
          </nav>
          <div className="space-y-3 text-[0.9375rem] md:col-span-4">
            {/* The developer license (§7.1) still names CCP hf., the company behind the Fenris Creations
                brand since May 2026, and asks for this notice "substantially as follows". */}
            <p data-ui="legal-notice">
              © CCP hf., operating as Fenris Creations. All rights reserved. "EVE", "EVE Online", "CCP",
              "Fenris Creations" and all related logos and images are trademarks or registered trademarks of
              CCP hf. EvETrace is a fan project and not affiliated with or endorsed by Fenris Creations.
            </p>
            <p className="text-muted-foreground">
              Ship renders, portraits and logos come from Fenris Creations’{" "}
              <a
                className="underline-offset-2 hover:underline"
                href="https://developers.eveonline.com/docs/services/image-server/"
              >
                EVE image server
              </a>
              .
            </p>
          </div>
        </div>
        <div className="mt-12 flex flex-wrap items-end justify-between gap-4 text-[0.9375rem] text-muted-foreground">
          <div className="space-y-1">
            <p data-ui="operator">
              Provided by{" "}
              <a
                href={OPERATOR.site}
                target="_blank"
                rel="noopener"
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                {OPERATOR.label}
              </a>{" "}
              · in game:{" "}
              <EntityLink
                kind="corporation"
                id={OPERATOR.corpId}
                name="Bitslix Inc."
                ticker="BLX-I"
                size={16}
                className="text-foreground"
              />
            </p>
            <p>EvETrace · data via ESI, zKillboard and the EVE Online forums, times in EVE time (UTC)</p>
          </div>
          <a
            href="#top"
            className="rounded-[var(--radius)] bg-primary px-3 py-1.5 font-medium text-primary-foreground transition-transform active:scale-95"
          >
            Back to top
          </a>
        </div>
      </div>
    </footer>
  );
}
