import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-12 w-72" />
      <div className="flex gap-2">
        <Skeleton className="h-9 w-24" />
        <Skeleton className="h-9 flex-1" />
        <Skeleton className="h-9 w-56" />
      </div>
      <Skeleton className="h-[60dvh] w-full rounded-[1.25rem]" />
    </div>
  );
}
