"use client";

import { type ReactNode, useEffect, useState } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";

/**
 * Dossier tabs on every screen size: one panel at a time, so a visitor never scrolls through the
 * whole dossier. The open tab is kept in the URL hash (#activity), so reloads, back and shared
 * links land on the same tab. Panels mount only when open, so heavy charts stay idle.
 */
export function DossierTabs({
  defaultValue,
  children,
  className,
}: {
  defaultValue: string;
  children: ReactNode;
  className?: string;
}) {
  const [value, setValue] = useState(defaultValue);

  // The server cannot see the hash: read it after hydration, and follow back/forward.
  useEffect(() => {
    const sync = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      const known =
        hash && document.querySelector(`[data-slot="tabs-trigger"][data-value="${CSS.escape(hash)}"]`);
      setValue(known ? hash : defaultValue);
      // A plain #anchor link changes the hash behind Next's back, and its next refresh would drop
      // it again; replaceState is patched by Next, so this hands the hash over to the router.
      if (known) window.history.replaceState(window.history.state, "", window.location.href);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [defaultValue]);

  const change = (next: string) => {
    setValue(next);
    const url = new URL(window.location.href);
    url.hash = next === defaultValue ? "" : next;
    window.history.replaceState(window.history.state, "", url);
  };

  return (
    <Tabs value={value} onValueChange={change} className={className}>
      {children}
    </Tabs>
  );
}

export function DossierPanel({
  value,
  label,
  className,
  children,
}: {
  value: string;
  /** Accessible name of the panel. */
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <TabsContent value={value} aria-label={label} className={className ? `mt-4 ${className}` : "mt-4"}>
      {children}
    </TabsContent>
  );
}
