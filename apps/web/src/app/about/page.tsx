import type { Metadata } from "next";
import Link from "next/link";
import type { CSSProperties } from "react";
import { EntityLink } from "@/components/entity/entity-link";
import { Photo } from "@/components/photo";
import { PAGE_COPY } from "@/lib/page-copy";
import { REPO_URL } from "@/lib/repo";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "About",
  description:
    "Why EVETrace exists: a modern take on EVE Who by a pilot who first used it in 2013 and came back to New Eden after years away, with more detail on every capsuleer, corporation and alliance.",
  path: PAGE_COPY.about.path,
});

const i = (n: number) => ({ "--i": n }) as CSSProperties;

const FACTS = [
  { value: "2013", label: "My first EVE Who lookup", color: "var(--sec-10)" },
  { value: "4", label: "Pilots side by side in Compare", color: "var(--sec-08)" },
  { value: "UTC", label: "Activity by hour, with a time zone estimate", color: "var(--sec-05)" },
  { value: "/pilot", label: "Same paths as EVE Who, just another domain", color: "var(--sec-03)" },
];

const AUDIENCES = [
  {
    title: "Tracing",
    color: "var(--sec-10)",
    text: "Before you hand someone roles, hangar access or a seat in fleet: follow the full trail of corporations, alliances, names and security status, with the short stays and odd turns marked.",
  },
  {
    title: "Recruiters",
    color: "var(--sec-07)",
    text: "Vet an applicant in minutes: do they hop corps every few weeks, leave when a war starts, arrive straight from a hostile group, or bring alts that always move together?",
  },
  {
    title: "Recon & intel",
    color: "var(--sec-04)",
    text: "Size up a corporation or alliance: when they are online, who they fly with, where members come from and go to, which wars they fight, and whether they are bleeding pilots.",
  },
];

const SIGNALS = [
  {
    title: "Corp hopping",
    text: "Frequent short stays are counted and flagged on the character.",
  },
  {
    title: "War dodging",
    text: "Pilots who leave within a week of their corporation going to war, or sit a war out and rejoin once it is over.",
  },
  {
    title: "Mass movements",
    text: "Groups of members leaving for, or arriving from, the same corporation within a few days.",
  },
  {
    title: "Alt candidates",
    text: "Characters that change corporations together, share killmails or have look-alike names.",
  },
  {
    title: "Character sales",
    text: "Character Bazaar threads on the forums, so a pilot who changed hands does not slip by.",
  },
  {
    title: "Recruitment",
    text: "Who is taking members, read from corporation descriptions, forum adverts and the joins we actually see.",
  },
];

const FEATURES = [
  {
    title: "Timelines",
    text: "Corporations, alliances, security status and killmail density on one zoomable axis, so a career reads at a glance.",
  },
  {
    title: "Possible alts",
    text: "Candidates from public data with an explained score: you see which signals added how many points. Hints, never proof.",
  },
  {
    title: "Network",
    text: "Who a pilot flies with, who they shoot at, and which alt candidates keep turning up in the same places.",
  },
  {
    title: "Corporation flows",
    text: "Where members came from and where they went, member counts over time and detected mass movements.",
  },
  {
    title: "Activity",
    text: "A heatmap of killmail hours in EVE time, so you know when a pilot or a corp is actually online.",
  },
  {
    title: "Compare",
    text: "Up to four characters on one shared time axis: pair signals, shared corporations, shared killmails, active hours.",
  },
];

const OPEN = [
  {
    title: "Fork it",
    color: "var(--sec-10)",
    text: "Copy the repository and make it yours. The MIT license allows private and commercial use, as long as the license notice stays in.",
  },
  {
    title: "Host it",
    color: "var(--sec-07)",
    text: "Run your own instance for your corporation or alliance: Docker Compose or plain Node, one SQLite file, and a step-by-step guide in the README.",
  },
  {
    title: "Build on it",
    color: "var(--sec-04)",
    text: "New features, fixes and sharper analysis are very welcome. Open an issue to talk an idea through, or send a pull request.",
  },
];

export default function AboutPage() {
  return (
    <div className="flex flex-col gap-board">
      {/* statement and photograph */}
      <section aria-labelledby="about-title" className="grid gap-board lg:grid-cols-12">
        <div
          className="rise flex flex-col justify-between gap-8 rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)] lg:col-span-7"
          style={i(0)}
        >
          <h1 id="about-title" className="display text-[clamp(2.5rem,4.3cqi,7.5rem)]">
            An old friend, <br />
            <span className="text-primary">rebuilt.</span>
          </h1>
          <p className="max-w-[48ch] text-[clamp(1.25rem,1.7cqi,2rem)] leading-snug">
            EVETrace is a modern background check for New Eden, built by a pilot who used EVE Who years ago
            and has just come back after a long break.
          </p>
        </div>
        <Photo
          typeId={11567}
          alt="Avatar-class titan"
          caption="Avatar titan"
          className="aspect-[16/10] lg:col-span-5 lg:aspect-auto lg:min-h-[clamp(18rem,28cqi,36rem)]"
          priority
          index={1}
        />
      </section>

      {/* the story, with a few figures beside it */}
      <section
        id="story"
        aria-labelledby="story-title"
        className="grid scroll-mt-6 gap-board lg:grid-cols-12"
      >
        <div className="rise rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)] lg:col-span-7" style={i(2)}>
          <h2 id="story-title" className="display text-[clamp(1.75rem,2.4cqi,3.5rem)]">
            The story
          </h2>
          <div className="mt-6 max-w-[64ch] space-y-4 text-lg text-muted-foreground">
            <p>
              I first used <span className="text-foreground">EVE Who</span> back in 2013. In those days it was
              the tab I opened whenever a new name showed up in local, in a recruitment channel or on a
              killmail: who is this, where have they been, who do they fly with? It answered those questions
              quickly and reliably.
            </p>
            <p>
              Then I stepped away from New Eden for eight or nine years. When I came back, EVE Who was still
              there, and I was glad to see it. But looking people up with it again over the last few days, I
              kept missing information: how a career unfolded over time, when someone is actually active, who
              keeps showing up next to them, and which other names might belong to the same player.
            </p>
            <p>
              So I decided to build a new version of my own, for anyone who wants to use it. EVETrace keeps
              what made EVE Who great (fast lookups, complete employment histories, simple links) and adds a
              lot more information and detail on top, in an interface that feels at home on today’s screens.
              The paths are the same as on EVE Who: swap the domain in an old link (say{" "}
              <span className="text-foreground">/character/…</span> or{" "}
              <span className="text-foreground">/pilot/…</span>) for EVETrace and it lands on the right page.
            </p>
            <p className="text-foreground">Fly safe, o7</p>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-board lg:col-span-5">
          {FACTS.map((f, n) => (
            <div
              key={f.label}
              className="rise flex min-h-[clamp(7rem,9cqi,12rem)] flex-col justify-end gap-2 rounded-lg p-[clamp(0.75rem,1.2cqi,1.5rem)] text-[#0b0d10]"
              style={{ ...i(n + 3), backgroundColor: f.color }}
            >
              <div className="text-[clamp(1.75rem,2.6cqi,3.5rem)] leading-none font-medium tracking-tight">
                {f.value}
              </div>
              <div className="text-sm leading-snug font-medium">{f.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* who it is for and what it catches */}
      <section id="purpose" aria-labelledby="purpose-title" className="scroll-mt-6 space-y-[var(--gap)]">
        <div className="rise rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)]" style={i(7)}>
          <h2 id="purpose-title" className="display text-[clamp(1.75rem,2.4cqi,3.5rem)]">
            What it’s for
          </h2>
          <p className="mt-4 max-w-[64ch] text-lg text-muted-foreground">
            EVETrace is a tracing tool. Put in a name and see where that pilot, corporation or alliance has
            been, who they keep company with, and what their history says about them.
          </p>
        </div>
        <ul className="grid gap-board lg:grid-cols-3">
          {AUDIENCES.map((a, n) => (
            <li
              key={a.title}
              className="rise flex flex-col gap-3 rounded-lg bg-card p-[clamp(1rem,1.4cqi,2rem)]"
              style={i(n + 8)}
            >
              <span aria-hidden className="h-1.5 w-12 rounded-full" style={{ backgroundColor: a.color }} />
              <h3 className="text-xl font-medium">{a.title}</h3>
              <p className="text-muted-foreground">{a.text}</p>
            </li>
          ))}
        </ul>
        <div className="rise rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)]" style={i(11)}>
          <h3 className="text-xl font-medium">What you can spot</h3>
          <dl className="mt-6 grid gap-x-10 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
            {SIGNALS.map((s) => (
              <div key={s.title}>
                <dt className="font-medium">{s.title}</dt>
                <dd className="mt-1 text-muted-foreground">{s.text}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-6 max-w-[64ch] text-sm text-muted-foreground">
            All of it comes from public data. These are hints to check, not verdicts.
          </p>
        </div>
      </section>

      {/* what EVETrace adds */}
      <section id="different" aria-labelledby="different-title" className="scroll-mt-6 space-y-[var(--gap)]">
        <div className="rise rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)]" style={i(12)}>
          <h2 id="different-title" className="display text-[clamp(1.75rem,2.4cqi,3.5rem)]">
            What’s new here
          </h2>
          <p className="mt-4 max-w-[64ch] text-lg text-muted-foreground">
            Every dossier still starts with the employment history. Around it, EVETrace adds the context
            recruiters and intel folks usually piece together by hand.
          </p>
        </div>
        <ul className="grid gap-board sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f, n) => (
            <li
              key={f.title}
              className="rise flex flex-col gap-3 rounded-lg bg-card p-[clamp(1rem,1.4cqi,2rem)]"
              style={i(n + 13)}
            >
              <h3 className="text-xl font-medium">{f.title}</h3>
              <p className="text-muted-foreground">{f.text}</p>
            </li>
          ))}
        </ul>
      </section>

      {/* open source: forks, self-hosting, contributions */}
      <section
        id="open-source"
        aria-labelledby="open-source-title"
        className="grid scroll-mt-6 gap-board lg:grid-cols-12"
      >
        <div className="rise rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)] lg:col-span-8" style={i(19)}>
          <h2 id="open-source-title" className="display text-[clamp(1.75rem,2.4cqi,3.5rem)]">
            Open source
          </h2>
          <p className="mt-4 max-w-[64ch] text-lg text-muted-foreground">
            EVETrace is open source under the MIT license. The whole thing is public: the web app, the worker
            that collects the data, and the analysis behind alts, wars and recruitment.
          </p>
          <ul className="mt-8 grid gap-x-10 gap-y-6 sm:grid-cols-3">
            {OPEN.map((o) => (
              <li key={o.title} className="flex flex-col gap-2">
                <span aria-hidden className="h-1.5 w-12 rounded-full" style={{ backgroundColor: o.color }} />
                <h3 className="text-xl font-medium">{o.title}</h3>
                <p className="text-muted-foreground">{o.text}</p>
              </li>
            ))}
          </ul>
          <p className="mt-8 max-w-[64ch] rounded-md bg-muted px-4 py-3 text-muted-foreground">
            <span className="font-medium text-foreground">One house rule for contributions:</span> the design,
            theme and page structure are fixed. Pull requests add features within that look rather than
            redesigning it. Your own fork is yours to shape however you like.
          </p>
        </div>
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener"
          className="rise group flex min-h-[clamp(12rem,16cqi,20rem)] flex-col justify-between gap-6 rounded-lg p-[clamp(1.25rem,2.2cqi,3rem)] text-[#0b0d10] lg:col-span-4"
          style={{ ...i(20), backgroundColor: "var(--sec-10)" }}
        >
          <span className="text-lg font-medium">Bitslix/evetrace · MIT</span>
          <span className="display text-[clamp(2rem,3cqi,4.5rem)] transition-transform duration-300 group-hover:translate-x-1">
            Source on GitHub →
          </span>
        </a>
      </section>

      {/* credits and a way back in */}
      <section
        id="credits"
        aria-labelledby="credits-title"
        className="grid scroll-mt-6 gap-board lg:grid-cols-12"
      >
        <div className="rise rounded-lg bg-card p-[clamp(1.25rem,2.2cqi,3rem)] lg:col-span-8" style={i(21)}>
          <h2 id="credits-title" className="display text-[clamp(1.75rem,2.4cqi,3.5rem)]">
            Thanks
          </h2>
          <div className="mt-6 max-w-[64ch] space-y-4 text-lg text-muted-foreground">
            <p>
              To <span className="text-foreground">Squizz Caphinator</span> for EVE Who and{" "}
              <a href="https://zkillboard.com" className="text-foreground underline-offset-2 hover:underline">
                zKillboard
              </a>
              , which set the standard for this kind of tool and still provide the killmails EVETrace learns
              from.
            </p>
            <p>
              To Fenris Creations (formerly CCP Games) for the{" "}
              <a
                href="https://esi.evetech.net/ui/"
                className="text-foreground underline-offset-2 hover:underline"
              >
                EVE Swagger Interface
              </a>
              , the image server and the forums, and to everyone who keeps New Eden interesting enough to look
              people up.
            </p>
            <p>
              EVETrace is a fan project, run by{" "}
              <EntityLink
                kind="corporation"
                id={98850534}
                name="Bitslix Inc."
                ticker="BLX-I"
                size={20}
                className="text-foreground"
              />
              . Ideas, bugs or a pilot that looks wrong? Open an issue on{" "}
              <a href={REPO_URL} className="text-foreground underline-offset-2 hover:underline">
                GitHub
              </a>{" "}
              or send an EVE mail to the corporation.
            </p>
          </div>
        </div>
        <Link
          href="/"
          className="rise group flex min-h-[clamp(12rem,16cqi,20rem)] flex-col justify-between gap-6 rounded-lg bg-primary p-[clamp(1.25rem,2.2cqi,3rem)] text-primary-foreground lg:col-span-4"
          style={i(22)}
        >
          <span className="text-lg font-medium">Ready when you are</span>
          <span className="display text-[clamp(2rem,3cqi,4.5rem)] transition-transform duration-300 group-hover:translate-x-1">
            Look someone up →
          </span>
        </Link>
      </section>
    </div>
  );
}
