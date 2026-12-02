"use client";
import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { signOut } from "@/lib/auth-client";

export function SignOutButton({ className }: { className?: string }) {
  const router = useRouter();
  return (
    <Button
      variant="outline"
      className={className}
      onClick={async () => {
        await signOut();
        router.replace("/login");
        router.refresh();
      }}
    >
      <LogOut /> Sign out
    </Button>
  );
}
