"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { motion } from "motion/react";
import { ArrowLeft, ChevronsUpDown, LogOut, Moon, Plus, Settings, Shield, Sun, User, Volume2, VolumeX } from "lucide-react";
import { useTheme } from "next-themes";
import {
  ADMIN_NAV_GROUPS,
  MEMBER_NAV_GROUPS,
  MOBILE_NAV,
  NOTIFICATIONS_ITEM,
  isActive,
  type NavGroup,
  type NavItem,
} from "./nav";
import { Avatar, BatchBadge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { DhwaniLogo } from "@/components/music/art";
import { InstallBanner, InstallButton } from "@/components/pwa/install";
import { signOut } from "@/lib/auth-client";
import { setSoundEnabled, soundEnabled } from "@/lib/sound";
import { cn } from "@/lib/utils";
import type { Permission } from "@/lib/permissions";
import type { KeyChip } from "@/server/services/keys";
import { KeyStrip } from "@/components/keys/key-strip";
import { NotificationBell } from "@/components/notifications/bell";

export type ShellUser = {
  name: string;
  image: string | null;
  roleLabel: string;
  batch: string | null;
  isAdmin: boolean;
  permissions: Permission[];
  unread: number;
  keys: KeyChip | null;
};

function useSound() {
  const [on, setOn] = React.useState(true);
  React.useEffect(() => {
    setOn(soundEnabled());
    const h = () => setOn(soundEnabled());
    window.addEventListener("dhwani:sound-change", h);
    return () => window.removeEventListener("dhwani:sound-change", h);
  }, []);
  return [on, (v: boolean) => setSoundEnabled(v)] as const;
}

function canSee(item: NavItem, permissions: Permission[]): boolean {
  if (item.anyOf) return item.anyOf.some((p) => permissions.includes(p));
  return !item.permission || permissions.includes(item.permission);
}

function routeContext(pathname: string, groups: NavGroup[], mode: "member" | "admin"): { group: string; label: string } {
  for (const g of groups) {
    for (const item of g.items) {
      if (isActive(pathname, item)) return { group: g.label, label: item.label };
    }
  }
  if (pathname.startsWith("/profile")) return { group: "Account", label: pathname === "/profile/edit" ? "Edit profile" : "My profile" };
  if (pathname.startsWith("/settings")) return { group: "Account", label: "Settings" };
  if (pathname.startsWith("/notifications")) return { group: "Account", label: NOTIFICATIONS_ITEM.label };
  if (pathname.startsWith("/check-in")) return { group: "Workspace", label: "Check in" };
  return { group: mode === "admin" ? "Admin" : "Dhwani", label: mode === "admin" ? "Console" : "Workspace" };
}

function SideLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const active = isActive(pathname, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors",
        active
          ? "bg-surface-2 font-medium text-ink"
          : "font-normal text-ink-2 hover:bg-surface-2/60 hover:text-ink",
      )}
    >
      {active ? <span className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full bg-lime-text" aria-hidden /> : null}
      <Icon className={cn("size-[16px] shrink-0", active ? "text-lime-text" : "text-ink-3")} strokeWidth={active ? 2.1 : 1.75} />
      <span className="truncate">{item.label}</span>
    </Link>
  );
}

function ThemeQuickToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);
  const isDark = mounted ? resolvedTheme === "dark" : true;
  return (
    <button
      type="button"
      onClick={() => setTheme(isDark ? "light" : "dark")}
      aria-label={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className="flex size-9 items-center justify-center rounded-full border border-line bg-surface text-ink-2 transition-colors hover:border-line-strong hover:text-ink"
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

function UserMenu({ user, compact }: { user: ShellUser; compact?: boolean }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [sound, setSound] = useSound();
  const item =
    "flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none data-[highlighted]:bg-surface-2";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className={cn(
            "flex items-center gap-2.5 text-left transition-colors hover:bg-surface-2",
            compact ? "rounded-full p-0.5" : "w-full rounded-xl border border-line/70 bg-bg/50 px-2.5 py-2 hover:border-line-strong",
          )}
          aria-label="Account menu"
        >
          <Avatar name={user.name} src={user.image} size={compact ? "sm" : "sm"} />
          {!compact ? (
            <>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 truncate text-[13px] font-semibold text-ink">
                  <span className="truncate">{user.name}</span>
                  <BatchBadge value={user.batch} />
                </span>
                <span className="block truncate text-[11.5px] text-ink-3">{user.roleLabel}</span>
              </span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-ink-3" aria-hidden />
            </>
          ) : null}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={compact ? "end" : "start"}
          side={compact ? "bottom" : "top"}
          sideOffset={8}
          className="z-50 w-60 animate-rise rounded-2xl border border-line bg-surface p-1.5 shadow-xl"
        >
          <DropdownMenu.Item className={item} onSelect={() => router.push("/profile")}>
            <User className="size-4" /> My profile
          </DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={() => router.push("/settings")}>
            <Settings className="size-4" /> Settings
          </DropdownMenu.Item>
          {user.isAdmin ? (
            <DropdownMenu.Item className={item} onSelect={() => router.push("/admin")}>
              <Shield className="size-4" /> Admin console
            </DropdownMenu.Item>
          ) : null}
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            className={item}
            onSelect={(e) => {
              e.preventDefault();
              setTheme(resolvedTheme === "dark" ? "light" : "dark");
            }}
          >
            {resolvedTheme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {resolvedTheme === "dark" ? "Light mode" : "Dark mode"}
          </DropdownMenu.Item>
          <DropdownMenu.Item
            className={item}
            onSelect={(e) => {
              e.preventDefault();
              setSound(!sound);
            }}
          >
            {sound ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            Sounds {sound ? "on" : "off"}
          </DropdownMenu.Item>
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          <DropdownMenu.Item
            className={cn(item, "text-danger")}
            onSelect={async () => {
              await signOut();
              router.replace("/login");
              router.refresh();
            }}
          >
            <LogOut className="size-4" /> Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AppShell({ user, mode, children }: { user: ShellUser; mode: "member" | "admin"; children: React.ReactNode }) {
  const pathname = usePathname();
  const groups: NavGroup[] =
    mode === "admin"
      ? ADMIN_NAV_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => canSee(i, user.permissions)) })).filter((g) => g.items.length > 0)
      : MEMBER_NAV_GROUPS;
  const flatNav = groups.flatMap((g) => g.items);
  const ctx = routeContext(pathname, groups, mode);

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15.25rem_1fr] lg:grid-cols-[15.75rem_1fr]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-surface md:flex">
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line/70 px-4">
          <Link href={mode === "admin" ? "/admin" : "/dashboard"} className="flex items-center gap-2.5">
            <DhwaniLogo size={32} />
            <span className="leading-none">
              <span className="flex items-center gap-1.5 font-display text-[17px] font-bold tracking-tight">
                Dhwani
                {mode === "admin" ? (
                  <span className="rounded-md bg-coral/15 px-1.5 py-0.5 font-sans text-[10px] font-semibold text-coral">
                    Admin
                  </span>
                ) : null}
              </span>
              <span className="mt-0.5 block text-[11px] text-ink-3">BIT Mesra</span>
            </span>
          </Link>
        </div>

        <div className="px-3 pb-2 pt-3">
          {mode === "member" ? (
            <Button asChild size="md" className="w-full justify-center rounded-xl" data-sound="strum">
              <Link href="/bookings/new">
                <Plus /> Book the room
              </Link>
            </Button>
          ) : (
            <Button asChild variant="outline" size="md" className="w-full justify-start rounded-xl">
              <Link href="/dashboard">
                <ArrowLeft /> Back to app
              </Link>
            </Button>
          )}
        </div>

        <nav className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-2 scrollbar-none" aria-label="Main">
          {groups.map((group) => (
            <div key={group.label}>
              <p className="mb-1 px-2.5 text-[11px] font-medium text-ink-3">{group.label}</p>
              <div className="flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <SideLink key={item.href} item={item} pathname={pathname} />
                ))}
              </div>
            </div>
          ))}

          {mode === "member" && user.isAdmin ? (
            <div className="border-t border-line/70 pt-3">
              <p className="mb-1 px-2.5 text-[11px] font-medium text-ink-3">Administration</p>
              <SideLink item={{ href: "/admin", label: "Admin console", icon: Shield }} pathname={pathname} />
            </div>
          ) : null}
        </nav>

        <div className="space-y-2 border-t border-line/80 p-3">
          <InstallButton className="w-full" />
          <UserMenu user={user} />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Desktop top bar */}
        <header className="sticky top-0 z-30 hidden h-16 items-center justify-between gap-4 border-b border-line/70 bg-bg/85 px-6 backdrop-blur-md md:flex lg:px-10">
          <div className="flex min-w-0 items-center gap-2 text-sm">
            <span className="text-ink-3">{ctx.group}</span>
            <span className="text-line-strong">/</span>
            <span className="truncate font-medium text-ink">{ctx.label}</span>
          </div>
          <div className="flex items-center gap-2.5">
            {user.keys ? <KeyStrip chip={user.keys} className="max-w-xs lg:max-w-sm" /> : null}
            <ThemeQuickToggle />
            <NotificationBell />
          </div>
        </header>

        {/* Mobile top bar */}
        <header className="pt-safe sticky top-0 z-30 border-b border-line/60 bg-bg/85 backdrop-blur-xl md:hidden">
          <div className="flex h-14 items-center gap-2 px-4">
            <Link href={mode === "admin" ? "/admin" : "/dashboard"} className="flex items-center gap-2">
              <DhwaniLogo size={30} />
              <span className="font-display text-lg font-bold tracking-tight">
                Dhwani{mode === "admin" ? <span className="ml-1 text-xs font-medium text-coral">admin</span> : null}
              </span>
            </Link>
            <div className="ml-auto flex items-center gap-1">
              {mode === "admin" ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/dashboard">App</Link>
                </Button>
              ) : user.isAdmin ? (
                <Button asChild variant="ghost" size="icon" aria-label="Admin console">
                  <Link href="/admin">
                    <Shield />
                  </Link>
                </Button>
              ) : null}
              <NotificationBell />
              <UserMenu user={user} compact />
            </div>
          </div>
          {user.keys ? <KeyStrip chip={user.keys} className="mx-3 mb-2" /> : null}
          {mode === "admin" ? (
            <nav className="flex gap-1 overflow-x-auto px-3 pb-2 scrollbar-none" aria-label="Admin">
              {flatNav.map((item) => {
                const active = isActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={cn(
                      "shrink-0 rounded-full px-3 py-1.5 text-[13px] font-medium",
                      active ? "bg-ink text-bg" : "bg-surface-2 text-ink-2",
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
          ) : null}
        </header>

        <main
          id="main"
          className={cn(
            "mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 md:px-8 md:pb-16 md:pt-8 lg:px-10",
            mode === "admin" && "pb-16",
          )}
        >
          {children}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      {mode === "member" ? (
        <nav
          aria-label="Primary"
          className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-line/70 bg-bg/85 backdrop-blur-xl md:hidden"
        >
          <ul className="mx-auto grid h-16 max-w-md grid-cols-5">
            {MOBILE_NAV.map((item) => {
              const active = isActive(pathname, item);
              const Icon = item.icon;
              const isBook = item.label === "Book";
              return (
                <li key={item.href} className="flex">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className="relative flex flex-1 flex-col items-center justify-center gap-1 text-[10.5px] font-medium"
                    data-sound={isBook ? "strum" : undefined}
                  >
                    {isBook ? (
                      <span
                        className={cn(
                          "-mt-7 flex size-14 items-center justify-center rounded-2xl bg-lime text-lime-ink shadow-[0_10px_30px_-8px_var(--lime)] transition-transform active:scale-90",
                          active && "ring-4 ring-lime/25",
                        )}
                      >
                        <Icon className="size-6" />
                      </span>
                    ) : (
                      <span className="relative flex h-7 w-12 items-center justify-center">
                        {active ? (
                          <motion.span
                            layoutId="mobile-pill"
                            className="absolute inset-0 rounded-full bg-lime/20"
                            transition={{ type: "spring", stiffness: 520, damping: 34 }}
                          />
                        ) : null}
                        <Icon className={cn("relative size-[21px] transition-colors", active ? "text-lime-text" : "text-ink-3")} />
                      </span>
                    )}
                    <span className={cn(active ? "text-ink" : "text-ink-3", isBook && "-mt-0.5")}>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
      {mode === "member" ? <InstallBanner /> : null}
    </div>
  );
}
