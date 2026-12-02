import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-5">
        <Skeleton className="h-64 rounded-[1.25rem]" />
        <Skeleton className="h-56 rounded-[1.25rem]" />
      </div>
      <Skeleton className="h-80 rounded-[1.25rem]" />
    </div>
  );
}
