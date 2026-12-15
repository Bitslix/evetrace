import type { Metadata, Viewport } from "next";
import { Jost } from "next/font/google";
import { CookieNotice } from "@/components/cookie-notice";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { ThemeProvider } from "@/components/theme-provider";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SITE_DESCRIPTION, SITE_NAME } from "@/lib/seo";
import { SITE_URL } from "@/lib/site-url";
import "./globals.css";
import { TerminalPromo } from "@/components/terminal-promo";
import { HEAD_SCRIPT } from "@/lib/head-scripts";

const jost = Jost({
  variable: "--font-jost",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "700"],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  applicationName: SITE_NAME,
  title: { default: SITE_NAME, template: `%s · ${SITE_NAME}` },
  description: SITE_DESCRIPTION,
  keywords: [
    "EVE Online",
    "background check",
    "corporation history",
    "alt finder",
    "recruitment",
    "intel",
    "zKillboard",
    "EVE Who",
  ],
  // EVE ids are long digit strings; stop iOS from turning them into phone links.
  formatDetection: { telephone: false },
  openGraph: { siteName: SITE_NAME, type: "website", locale: "en_US" },
  twitter: { card: "summary_large_image" },
};

/** theme-color also tints Discord's embed bar and the mobile browser chrome. */
export const viewport: Viewport = {
  themeColor: "#f2a43a",
  colorScheme: "dark light",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${jost.variable} h-full antialiased`}>
      <head>
        {/* biome-ignore lint/security/noDangerouslySetInnerHtml: static script, applies the saved corner style before paint */}
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem disableTransitionOnChange>
          <TooltipProvider>
            <TerminalPromo />
            <SiteHeader />
            <main className="page flex-1 pt-2 pb-8">{children}</main>
            <SiteFooter />
            <CookieNotice />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
