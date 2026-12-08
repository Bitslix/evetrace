import Link from "next/link";
import { SearchCommand } from "@/components/search-command";
import { ThemeToggle } from "@/components/theme-toggle";

const nav = [
  { href: "/corp", label: "Corporations" },
  { href: "/alli", label: "Alliances" },
  { href: "/compare", label: "Compare" },
  { href: "/stats", label: "Stats" },
];

/** A plain bar: wordmark, four links, the search action. No chrome. */
export function SiteHeader() {
  return (
    <header id="top" className="page flex h-16 items-center gap-6">
      <Link href="/" className="display text-2xl leading-none" aria-label="EvETrace home">
        Eve<span className="text-primary">trace</span>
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
      </nav>
      <div className="ml-auto flex items-center gap-2">
        <SearchCommand />
        <ThemeToggle />
      </div>
    </header>
  );
}
