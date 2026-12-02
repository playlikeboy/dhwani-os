import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <Skeleton className="h-12 w-44" />
      {Array.from({ length: 4 }, (_, i) => (
        <Skeleton key={i} className="h-44" />
      ))}
    </div>
  );
}
