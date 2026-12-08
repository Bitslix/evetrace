import { Skeleton } from "@/components/ui/skeleton";

export function EntityPageSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-5 rounded-xl border p-6">
        <Skeleton className="size-24 rounded-md" />
        <div className="flex-1 space-y-3">
          <Skeleton className="h-7 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="flex gap-6">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-24" />
            ))}
          </div>
        </div>
      </div>
      <Skeleton className="h-8 w-72" />
      <Skeleton className="h-96 w-full" />
    </div>
  );
}
