"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardList,
  Home,
  LogOut,
  Package,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SessionPayload } from "@/lib/session";
import { NotificationBell } from "@/components/notification-bell";

const TABS = [
  { href: "/warehouse", label: "Home", shortLabel: "Home", icon: Home },
  { href: "/warehouse/mechanics", label: "Parts with Mechanics", shortLabel: "Mechanics", icon: ClipboardList },
  { href: "/warehouse/details", label: "Products", shortLabel: "Products", icon: Package },
];

export function WarehouseShell({
  user,
  children,
}: {
  user: SessionPayload;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [loggingOut, setLoggingOut] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const isPending = Boolean(pendingHref && pendingHref !== pathname);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
      toast.success("Signed out");
    } finally {
      window.location.replace("/login");
    }
  }

  const whBadge =
    user.role === "SUPER_ADMIN"
      ? "ALL WH"
      : user.defaultWarehouseCode || "WH";

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col overflow-x-hidden bg-zinc-50 pb-20 text-zinc-950">
      {isPending && (
        <div
          aria-label="Navigating"
          className="no-print fixed inset-x-0 top-0 z-50 h-0.5 bg-blue-200"
        >
          <div className="h-full w-1/2 animate-pulse bg-blue-700" />
        </div>
      )}

      <header className="no-print sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/warehouse" className="shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/lisco-logo.png"
              alt="LISCO"
              className="h-7 w-auto object-contain"
            />
          </Link>
          <span className="truncate rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-semibold uppercase text-blue-800">
            {whBadge}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <NotificationBell endpoint="/api/warehouse/notifications" />
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            aria-label="Sign out"
            className="inline-flex h-10 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" />
            <span>{loggingOut ? "..." : "Logout"}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 space-y-4 p-4">{children}</main>

      <nav
        aria-label="Warehouse operator bottom navigation"
        className="no-print fixed bottom-0 left-1/2 z-40 grid w-full max-w-md -translate-x-1/2 grid-cols-3 border-t border-zinc-200 bg-white"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active =
            tab.href === "/warehouse"
              ? pathname === "/warehouse" ||
                pathname.startsWith("/warehouse/in") ||
                pathname.startsWith("/warehouse/out") ||
                pathname.startsWith("/warehouse/mechanic/")
              : pathname.startsWith(tab.href);
          const loadingThis = isPending && pendingHref === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              prefetch
              onClick={() => {
                if (tab.href !== pathname) {
                  setPendingHref(tab.href);
                }
              }}
              className={cn(
                "flex min-h-16 flex-col items-center justify-center gap-0.5 px-1 text-xs font-semibold transition",
                active
                  ? "bg-blue-50/80 text-blue-700"
                  : loadingThis
                  ? "bg-blue-50/40 text-blue-600"
                  : "text-zinc-600 hover:text-zinc-950"
              )}
            >
              <Icon className={cn("h-5 w-5", loadingThis && "animate-pulse")} />
              <span className="truncate">{tab.shortLabel ?? tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
