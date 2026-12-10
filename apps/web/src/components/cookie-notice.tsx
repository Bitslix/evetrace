"use client";

import { CookieIcon, XIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** localStorage key: the notice was acknowledged (with the date, in case its text changes later). */
const KEY = "evetrace-storage-notice";
const VERSION = "1";

/**
 * Slim notice at the bottom of the page about what EVETrace keeps in the browser. Everything is
 * needed for the site to work (no tracking, no ads, no third-party cookies), so it informs and
 * asks for no consent. Shown until acknowledged; rendered only in the browser, so it never shifts
 * the server-rendered layout.
 */
export function CookieNotice() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    try {
      setOpen(localStorage.getItem(KEY) !== VERSION);
    } catch {
      // Storage blocked: nothing is stored either, so there is nothing to tell.
    }
  }, []);

  if (!open) return null;

  const close = () => {
    try {
      localStorage.setItem(KEY, VERSION);
    } catch {}
    setOpen(false);
  };

  return (
    <section
      aria-label="Cookies and local storage"
      data-ui="cookie-notice"
      className="fixed inset-x-3 bottom-3 z-40 mx-auto flex max-w-2xl animate-in items-center gap-3 rounded-lg border bg-popover/95 py-2 pr-2 pl-3 text-sm text-popover-foreground shadow-lg backdrop-blur fade-in-0 slide-in-from-bottom-4 duration-300"
    >
      <CookieIcon className="size-4 shrink-0 text-primary" aria-hidden />
      <p className="min-w-0 flex-1 leading-snug text-muted-foreground">
        No tracking, no ads. We only keep what the site needs: your{" "}
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              className="cursor-help text-foreground underline decoration-dotted underline-offset-2"
            >
              display settings and EVE login
            </button>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-80">
            <ul className="list-disc space-y-1 pl-4">
              <li>
                Theme (dark / light) and corner style: in your browser's local storage, never sent to us.
              </li>
              <li>
                EVE login ("Verify me"): one cookie that lives for 10 minutes while you log in with EVE
                Online, to check that the login is yours.
              </li>
              <li>This notice: that you closed it, in local storage.</li>
            </ul>
          </TooltipContent>
        </Tooltip>
        .
      </p>
      <Button size="sm" onClick={close} data-ui="cookie-ok">
        Got it
      </Button>
      <Button
        size="icon-sm"
        variant="ghost"
        onClick={close}
        aria-label="Close"
        className="hidden sm:inline-flex"
      >
        <XIcon />
      </Button>
    </section>
  );
}
