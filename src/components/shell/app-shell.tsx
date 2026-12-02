"use client";
import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { motion } from "motion/react";
import { Bell, LogOut, Moon, Plus, Settings, Shield, Sun, User, Volume2, VolumeX } from "lucide-react";
import { useTheme } from "next-themes";
import { ADMIN_NAV, MEMBER_NAV, MOBILE_NAV, isActive, type NavItem } from "./nav";
import { Avatar, BatchBadge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { DhwaniLogo, Equalizer } from "@/components/music/art";
import { InstallBanner, InstallButton } from "@/components/pwa/install";
import { signOut } from "@/lib/auth-client";
import { setSoundEnabled, soundEnabled } from "@/lib/sound";
import { cn } from "@/lib/utils";
import type { Permission } from "@/lib/permissions";
import type { KeyChip } from "@/server/services/keys";
import { KeyStrip } from "@/components/keys/key-strip";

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

function SideLink({ item, pathname, layoutId }: { item: NavItem; pathname: string; layoutId: string }) {
  const active = isActive(pathname, item);
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "group relative flex h-10 items-center gap-3 rounded-xl px-3 text-[14px] font-medium transition-colors",
        active ? "text-ink" : "text-ink-3 hover:bg-surface-2 hover:text-ink",
      )}
    >
      {active ? (
        <motion.span
          layoutId={layoutId}
          className="absolute inset-0 rounded-xl bg-surface-2"
          transition={{ type: "spring", stiffness: 500, damping: 38 }}
        />
      ) : null}
      <Icon className={cn("relative size-[18px] transition-transform group-hover:scale-110", active && "text-lime-text")} />
      <span className="relative">{item.label}</span>
      {active ? <Equalizer bars={3} className="relative ml-auto h-3 text-lime-text" /> : null}
    </Link>
  );
}

function UserMenu({ user, compact }: { user: ShellUser; compact?: boolean }) {
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const [sound, setSound] = useSound();
  const item =
    "flex h-10 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none data-[highlighted]:bg-surface-2";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          className={cn(
            "flex items-center gap-2.5 rounded-full text-left transition-colors hover:bg-surface-2",
            compact ? "p-0.5" : "w-full rounded-2xl p-2",
          )}
          aria-label="Account menu"
        >
          <Avatar name={user.name} src={user.image} size={compact ? "sm" : "md"} />
          {!compact ? (
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 truncate text-sm font-semibold">
                <span className="truncate">{user.name}</span>
                <BatchBadge value={user.batch} />
              </span>
              <span className="block truncate text-xs text-ink-3">{user.roleLabel}</span>
            </span>
          ) : null}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={8}
          className="z-50 w-60 animate-rise rounded-2xl border border-line bg-surface p-1.5 shadow-2xl"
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

function BellLink({ unread }: { unread: number }) {
  return (
    <Link
      href="/notifications"
      className="relative flex size-10 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
      aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
    >
      <Bell className={cn("size-[19px]", unread > 0 && "origin-top animate-[hit_1.6s_ease-in-out_2]")} />
      {unread > 0 ? (
        <span className="absolute right-1 top-1 flex min-w-4 items-center justify-center rounded-full bg-coral px-1 text-[10px] font-bold leading-4 text-coral-ink">
          {unread > 9 ? "9+" : unread}
        </span>
      ) : null}
    </Link>
  );
}

export function AppShell({ user, mode, children }: { user: ShellUser; mode: "member" | "admin"; children: React.ReactNode }) {
  const pathname = usePathname();
  const nav = mode === "admin" ? ADMIN_NAV.filter((i) => !i.permission || user.permissions.includes(i.permission)) : MEMBER_NAV;
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[16.5rem_1fr]">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r border-line bg-bg/80 px-3 py-4 backdrop-blur md:flex">
        <Link href={mode === "admin" ? "/admin" : "/dashboard"} className="mb-6 flex items-center gap-2.5 px-2">
          <DhwaniLogo size={34} />
          <span className="leading-none">
            <span className="block font-display text-lg font-bold tracking-tight">Dhwani</span>
            <span className="label-mono !text-[9px]">{mode === "admin" ? "admin console" : "music os"}</span>
          </span>
        </Link>
        {mode === "member" ? (
          <Button asChild className="mb-5" data-sound="strum">
            <Link href="/bookings/new">
              <Plus /> Book the room
            </Link>
          </Button>
        ) : (
          <Button asChild variant="outline" className="mb-5">
            <Link href="/dashboard">← Back to app</Link>
          </Button>
        )}
        <nav className="flex flex-1 flex-col gap-0.5 overflow-y-auto scrollbar-none" aria-label="Main">
          {nav.map((item) => (
            <SideLink key={item.href} item={item} pathname={pathname} layoutId={`side-${mode}`} />
          ))}
          {mode === "member" && user.isAdmin ? (
            <>
              <p className="label-mono mb-1 mt-5 px-3">Admin</p>
              <SideLink
                item={{ href: "/admin", label: "Admin console", icon: Shield }}
                pathname={pathname}
                layoutId="side-member"
              />
            </>
          ) : null}
        </nav>
        <div className="mt-3 space-y-2 border-t border-line pt-3">
          <InstallButton className="w-full" />
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1">
              <UserMenu user={user} />
            </div>
            <BellLink unread={user.unread} />
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Mobile top bar */}
        <header className="pt-safe sticky top-0 z-30 border-b border-line/60 bg-bg/80 backdrop-blur-xl md:hidden">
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
              <BellLink unread={user.unread} />
              <UserMenu user={user} compact />
            </div>
          </div>
          {user.keys ? <KeyStrip chip={user.keys} className="mx-3 mb-2" /> : null}
          {mode === "admin" ? (
            <nav className="flex gap-1 overflow-x-auto px-3 pb-2 scrollbar-none" aria-label="Admin">
              {nav.map((item) => {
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

        {user.keys ? (
          <div className="sticky top-0 z-30 hidden border-b border-line/60 bg-bg/80 px-10 py-2.5 backdrop-blur-xl md:block">
            <div className="mx-auto flex max-w-6xl items-center justify-end">
              <KeyStrip chip={user.keys} />
            </div>
          </div>
        ) : null}
        <main
          id="main"
          className={cn(
            "mx-auto w-full max-w-6xl flex-1 px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 sm:px-6 md:px-10 md:pb-16 md:pt-10",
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
