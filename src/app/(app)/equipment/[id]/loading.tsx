import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-44 w-full rounded-[1.5rem]" />
      <Skeleton className="h-6 w-40" />
      <Skeleton className="h-56 w-full rounded-[1.5rem]" />
    </div>
  );
}
