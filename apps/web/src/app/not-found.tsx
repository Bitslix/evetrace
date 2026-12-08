import { SearchXIcon } from "lucide-react";
import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 py-24 text-center">
      <SearchXIcon className="size-10 text-muted-foreground" />
      <h1 className="text-2xl font-semibold tracking-tight">Not found</h1>
      <p className="text-sm text-muted-foreground">
        There is no character, corporation or alliance at this address. Try the search (press{" "}
        <kbd className="rounded border px-1 tabular-nums text-xs">/</kbd>) or paste an id.
      </p>
      <Link href="/" className="text-sm text-primary hover:underline">
        Back to the dashboard
      </Link>
    </div>
  );
}
