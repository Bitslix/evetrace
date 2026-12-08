"use client";

import { SquareIcon, SquareRoundCornerIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

/** localStorage key; read before first paint by CORNERS_SCRIPT so rounded corners never flash square. */
const KEY = "corners";

/** Inline in <head>: applies a saved "rounded" choice before the page paints. */
export const CORNERS_SCRIPT = `try{if(localStorage.getItem("${KEY}")==="rounded")document.documentElement.dataset.corners="rounded"}catch(e){}`;

/**
 * Square corners by default; one click rounds cards, buttons and tabs (globals.css sets --radius,
 * which every radius token derives from). Pills and avatars stay round either way. The icon shows
 * the other state, the one a click switches to.
 */
export function CornersToggle() {
  const toggle = () => {
    const root = document.documentElement;
    const rounded = root.dataset.corners !== "rounded";
    if (rounded) root.dataset.corners = "rounded";
    else delete root.dataset.corners;
    try {
      localStorage.setItem(KEY, rounded ? "rounded" : "square");
    } catch {}
  };
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Toggle rounded corners"
      title="Rounded / square corners"
      onClick={toggle}
    >
      <SquareRoundCornerIcon className="size-4 in-data-[corners=rounded]:hidden" />
      <SquareIcon className="hidden size-4 in-data-[corners=rounded]:block" />
    </Button>
  );
}
