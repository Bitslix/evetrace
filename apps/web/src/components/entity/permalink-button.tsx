"use client";

import { CheckIcon, LinkIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** Copy through a hidden text field; true when the browser says it worked. */
function legacyCopy(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.append(field);
  field.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

const NOUN = { character: "pilot", corporation: "corporation", alliance: "alliance" } as const;

/**
 * Icon button in the dossier head: copies the page's permanent link, which unfurls into the
 * preview card (Open Graph image) in Discord, Slack and the like.
 */
export function PermalinkButton({ url, kind }: { url: string; kind: keyof typeof NOUN }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (state === "idle") return;
    const t = setTimeout(() => setState("idle"), 2000);
    return () => clearTimeout(t);
  }, [state]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setState("copied");
    } catch {
      // No async clipboard (plain http, an embedded view, a denied permission): the old way.
      setState(legacyCopy(url) ? "copied" : "failed");
    }
    // Keep the tooltip up to confirm, also after a click on a touch screen.
    setOpen(true);
  };

  return (
    <Tooltip open={open || state !== "idle"} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={copy}
          aria-label={`Copy permanent link to this ${NOUN[kind]}`}
          data-ui="permalink"
          className="text-muted-foreground hover:text-foreground"
        >
          {state === "copied" ? (
            <CheckIcon className="text-emerald-600 dark:text-emerald-400" />
          ) : (
            <LinkIcon />
          )}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="end" className="max-w-64">
        {state === "copied" ? (
          "Link copied"
        ) : state === "failed" ? (
          <>The browser blocked the clipboard. The link: {url}</>
        ) : (
          <div className="space-y-0.5">
            <div className="font-medium">Copy permanent link</div>
            <div className="opacity-80">
              Shared in Discord, Slack and the like, it shows this {NOUN[kind]}'s preview card.
            </div>
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  );
}
