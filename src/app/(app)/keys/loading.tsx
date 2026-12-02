import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-16 w-2/3" />
      <Skeleton className="h-72 rounded-3xl" />
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="flex gap-4">
          <Skeleton className="size-11 rounded-full" />
          <Skeleton className="h-24 flex-1 rounded-2xl" />
        </div>
      ))}
    </div>
  );
}
