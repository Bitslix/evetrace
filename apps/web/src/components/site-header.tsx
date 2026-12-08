import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import { CornersToggle } from "@/components/corners-toggle";
import { SearchCommand } from "@/components/search-command";
import { ThemeToggle } from "@/components/theme-toggle";
import { REPO_URL } from "@/lib/repo";

const nav = [
  { href: "/corp", label: "Corporations" },
  { href: "/alli", label: "Alliances" },
  { href: "/compare", label: "Compare" },
  { href: "/stats", label: "Stats" },
  { href: "/about", label: "About" },
];

/** A plain bar: wordmark, the section links plus the source repo, the search action. No chrome. */
export function SiteHeader() {
  return (
    <header id="top" className="page flex h-16 items-center gap-6">
      <Link href="/" className="display text-2xl leading-none" aria-label="EVETrace home">
        EVE<span className="text-primary">trace</span>
      </Link>
      <nav className="hidden items-center gap-5 text-[0.9375rem] md:flex" aria-label="Main">
        {nav.map((n) => (
          <Link
            key={n.href}
            href={n.href}
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            {n.label}
          </Link>
        ))}
        <a
          href={REPO_URL}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground"
        >
          GitHub
          <ArrowUpRightIcon aria-hidden className="size-3.5" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <SearchCommand />
        <ThemeToggle />
        <CornersToggle />
      </div>
    </header>
  );
}
