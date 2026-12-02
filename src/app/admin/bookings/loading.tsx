import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-5">
      <Skeleton className="h-12 w-56" />
      <Skeleton className="h-32 rounded-[1.25rem]" />
      <Skeleton className="h-14 rounded-[1.25rem]" />
      <Skeleton className="h-96 rounded-[1.25rem]" />
    </div>
  );
}
