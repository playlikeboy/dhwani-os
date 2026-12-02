import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-6" aria-busy="true">
      <Skeleton className="h-4 w-32" />
      <Skeleton className="h-12 w-64" />
      <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6">
          <Skeleton className="h-80 rounded-[1.25rem]" />
          <Skeleton className="h-48 rounded-[1.25rem]" />
        </div>
        <Skeleton className="h-96 rounded-[1.25rem]" />
      </div>
    </div>
  );
}
