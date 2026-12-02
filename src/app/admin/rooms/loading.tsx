import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-12 w-64" />
      <Skeleton className="h-96 rounded-[1.25rem]" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-[1.25rem]" />
        <Skeleton className="h-64 rounded-[1.25rem]" />
      </div>
    </div>
  );
}
