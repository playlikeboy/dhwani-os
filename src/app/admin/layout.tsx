import type { Metadata } from "next";
import { AppShell } from "@/components/shell/app-shell";
import { requireAdmin } from "@/server/session";
import { shellUserFor } from "@/server/shell";

export const metadata: Metadata = { title: { default: "Admin", template: "%s · Admin · Dhwani OS" }, robots: { index: false } };

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireAdmin();
  return (
    <AppShell user={await shellUserFor(actor)} mode="admin">
      {children}
    </AppShell>
  );
}
