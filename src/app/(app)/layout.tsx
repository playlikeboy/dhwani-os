import { AppShell } from "@/components/shell/app-shell";
import { requireMember } from "@/server/session";
import { shellUserFor } from "@/server/shell";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireMember();
  return (
    <AppShell user={await shellUserFor(actor)} mode="member">
      {children}
    </AppShell>
  );
}
