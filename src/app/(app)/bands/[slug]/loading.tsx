import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Loading band">
      <Skeleton className="h-56 rounded-[1.75rem] sm:h-64" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-28 rounded-[1.25rem]" />
        ))}
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <Skeleton className="h-44 rounded-[1.25rem]" />
          <Skeleton className="h-60 rounded-[1.25rem]" />
        </div>
        <div className="space-y-6">
          <Skeleton className="h-40 rounded-[1.25rem]" />
          <Skeleton className="h-40 rounded-[1.25rem]" />
        </div>
      </div>
    </div>
  );
}
