import { Skeleton } from "@/components/ui/primitives";

export default function Loading() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-12 w-72" />
      <Skeleton className="h-9 w-56 rounded-full" />
      <div className="grid gap-6 xl:grid-cols-[1fr_26rem]">
        <div className="space-y-5">
          <Skeleton className="h-64" />
          <Skeleton className="h-96" />
        </div>
        <Skeleton className="hidden h-[36rem] xl:block" />
      </div>
    </div>
  );
}
