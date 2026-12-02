import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <Skeleton className="h-12 w-48" />
      <Skeleton className="h-60 rounded-[1.25rem]" />
    </div>
  );
}
