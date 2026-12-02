import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-12 w-64" />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <div className="flex gap-1.5">
            {Array.from({ length: 7 }, (_, i) => (
              <Skeleton key={i} className="h-16 w-12 rounded-2xl" />
            ))}
          </div>
          <Skeleton className="h-80 rounded-[1.25rem]" />
        </div>
        <Skeleton className="h-[32rem] rounded-[1.25rem]" />
      </div>
    </div>
  );
}
