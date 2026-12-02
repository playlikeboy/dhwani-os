import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { GearArt } from "@/components/equipment/gear-art";

export default function NotFound() {
  return (
    <EmptyState
      art={<GearArt category="other" className="size-14" />}
      title="That item isn't on the gear board"
      description="It may have been retired from the inventory."
      action={
        <Button asChild>
          <Link href="/equipment">Back to gear</Link>
        </Button>
      }
      className="card"
    />
  );
}
