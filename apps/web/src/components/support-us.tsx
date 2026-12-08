"use client";

import { CheckIcon, CopyIcon, HeartHandshakeIcon } from "lucide-react";
import { useState } from "react";
import { EntityLink } from "@/components/entity/entity-link";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/** The corporation that receives ISK donations. */
const CORP = { id: 98850534, name: "Bitslix Inc.", ticker: "BLX-I" };

/** Footer entry: a hint on hover, and on click a thank-you with how to send ISK to the corp. */
export function SupportUs({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(CORP.name);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the name is right there to type.
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <button type="button" className={className} data-ui="support-us">
              Support us
            </button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={6}>
          Like EvETrace? You can support us with ISK in game.
        </TooltipContent>
      </Tooltip>
      <DialogContent className="sm:max-w-md" data-ui="support-dialog">
        <DialogHeader>
          <div className="mb-1 flex size-10 items-center justify-center rounded-full bg-primary/15 text-primary">
            <HeartHandshakeIcon className="size-5" />
          </div>
          <DialogTitle className="text-base">Thank you, capsuleer!</DialogTitle>
          <DialogDescription>
            EvETrace is free and has no ads. If it saves you time when you vet a pilot or read a corporation,
            a few ISK help keep it running.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
          {/* Following the link leaves the dialog behind. */}
          {/* biome-ignore lint/a11y/noStaticElementInteractions: closes on the link's click only */}
          {/* biome-ignore lint/a11y/useKeyWithClickEvents: the link inside handles the keyboard */}
          <div onClick={() => setOpen(false)} className="min-w-0">
            <EntityLink
              kind="corporation"
              id={CORP.id}
              name={CORP.name}
              ticker={CORP.ticker}
              size={32}
              className="font-medium"
            />
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">Corporation ID {CORP.id}</p>
          </div>
          <Button variant="outline" size="sm" onClick={copy} aria-label={`Copy "${CORP.name}"`}>
            {copied ? <CheckIcon /> : <CopyIcon />}
            {copied ? "Copied" : "Copy name"}
          </Button>
        </div>

        <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
          <li>
            In game, search for <span className="text-foreground">{CORP.name}</span> and open its corporation
            info.
          </li>
          <li>
            Choose <span className="text-foreground">Give Money</span> and send any amount you like.
          </li>
          <li>
            Please send the ISK to the <span className="text-foreground">corporation</span>, not to one of its
            pilots.
          </li>
        </ol>

        <DialogFooter>
          <DialogClose asChild>
            <Button>Fly safe, o7</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
