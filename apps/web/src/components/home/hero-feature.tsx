import type { EveEvent } from "@evetrace/shared";
import { ArrowUpRightIcon, InfoIcon, SparklesIcon } from "lucide-react";
import Image from "next/image";
import type { CSSProperties } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { fmtDate } from "@/lib/format";
import { REFERRAL_SP, REFERRAL_URL } from "@/lib/promo";

/** Leshak, a Triglavian battleship: the backdrop of the offer when no event runs. */
const PROMO_RENDER = "https://images.evetech.net/types/47271/render?size=1024";

const DISCLOSURE =
  "This is EVE Online's recruitment program. Fenris Creations adds the skill points to your new account, and EVETrace may earn an in-game reward from Fenris Creations if you subscribe later. It costs you nothing.";

function Disclosure({ className }: { className?: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" aria-label="About this offer" className={`cursor-help ${className ?? ""}`}>
          <InfoIcon className="size-3.5" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-80">
        {DISCLOSURE}
      </TooltipContent>
    </Tooltip>
  );
}

/** Slim strip under the event artwork: the offer for new players, small. */
function ReferralStrip() {
  return (
    <div
      className="flex items-center gap-2 bg-primary px-3 py-2 text-sm text-primary-foreground"
      data-ui="referral-strip"
    >
      <SparklesIcon className="size-4 shrink-0" aria-hidden />
      <a
        href={REFERRAL_URL}
        target="_blank"
        rel="sponsored noopener"
        className="min-w-0 flex-1 truncate font-medium hover:underline"
      >
        New to EVE? Sign up through EVETrace and get {REFERRAL_SP} skill points free
      </a>
      <Disclosure className="shrink-0 opacity-70 hover:opacity-100" />
    </div>
  );
}

/** The running event with its artwork, linking to Fenris Creations' article. */
function EventTile({ event }: { event: EveEvent }) {
  return (
    <a
      href={event.link}
      target="_blank"
      rel="noopener"
      className="group relative min-h-0 flex-1 overflow-hidden"
      data-ui="eve-event"
    >
      {event.image && (
        <Image
          unoptimized
          src={event.image}
          alt=""
          fill
          loading="lazy"
          fetchPriority="high"
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-cover object-[30%_center] transition-transform duration-700 group-hover:scale-[1.02]"
        />
      )}
      <span className="absolute top-2 right-2 flex items-center gap-1.5 rounded-md bg-background px-2 py-1 text-sm">
        <span className="size-2 animate-pulse rounded-full bg-emerald-500" aria-hidden />
        Live in EVE Online · until {fmtDate(event.endsAt)}
      </span>
      <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 bg-gradient-to-t from-black/85 via-black/50 to-transparent p-[clamp(0.75rem,1.2cqi,1.5rem)] pt-16 text-white">
        <span className="text-[clamp(1.1rem,1.5cqi,1.75rem)] leading-tight font-medium">{event.title}</span>
        <span className="flex shrink-0 items-center gap-1 text-sm opacity-80 group-hover:opacity-100">
          eveonline.com <ArrowUpRightIcon className="size-4" />
        </span>
      </div>
    </a>
  );
}

/** No event: the tile is the offer for new players, over a ship render. */
function ReferralTile() {
  return (
    <div className="relative min-h-0 flex-1" data-ui="referral">
      <Image
        unoptimized
        src={PROMO_RENDER}
        alt=""
        fill
        loading="lazy"
        fetchPriority="high"
        sizes="(min-width: 1024px) 50vw, 100vw"
        className="drift object-cover brightness-[0.55] saturate-[0.85]"
      />
      <div className="absolute inset-0 flex flex-col justify-end gap-3 bg-gradient-to-t from-black/80 via-black/30 to-transparent p-[clamp(1rem,1.8cqi,2.5rem)] text-white">
        <span className="text-sm font-medium tracking-wide text-primary uppercase">New to EVE Online?</span>
        <span className="display max-w-[18ch] text-[clamp(1.75rem,2.8cqi,4rem)]">
          {REFERRAL_SP} skill points free
        </span>
        <p className="max-w-[48ch] text-sm text-white/80">
          Play free as an Alpha pilot. Sign up through EVETrace and Fenris Creations adds {REFERRAL_SP} skill
          points for skills of your choice, about 20 days of training.
        </p>
        <div className="flex items-center gap-3">
          <a
            href={REFERRAL_URL}
            target="_blank"
            rel="sponsored noopener"
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            Start playing free <ArrowUpRightIcon className="size-4" />
          </a>
          <Disclosure className="text-white/70 hover:text-white" />
        </div>
      </div>
      <span className="absolute top-2 left-2 rounded-md bg-background px-2 py-1 text-sm">
        Leshak · EVE image server
      </span>
    </div>
  );
}

/**
 * The picture tile of the home page: the in-game event running now (artwork from Fenris Creations' article),
 * with a slim offer for new players under it; without an event, the offer itself. Decoration
 * like the photographs: hidden on phones, so they never fetch it.
 */
export function HeroFeature({
  event,
  className,
  index,
}: {
  event: EveEvent | null;
  className?: string;
  index: number;
}) {
  return (
    <figure
      className={`rise relative flex flex-col overflow-hidden rounded-lg bg-black max-md:hidden ${className ?? ""}`}
      style={{ "--i": index } as CSSProperties}
    >
      {event ? <EventTile event={event} /> : REFERRAL_URL ? <ReferralTile /> : null}
      {event && REFERRAL_URL && <ReferralStrip />}
    </figure>
  );
}
