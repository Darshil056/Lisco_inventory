"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ClipboardCheck,
  LogOut,
  Package,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SessionPayload } from "@/lib/session";
import { NotificationBell } from "@/components/notification-bell";

const TABS = [
  { href: "/mechanic/acknowledge", label: "Acknowledge", icon: ClipboardCheck },
  { href: "/mechanic/products", label: "My Products", icon: Package },
];

export function MechanicShell({
  user,
  children,
}: {
  user: SessionPayload;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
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
      try {
        localStorage.removeItem("lisco_mech_tickets_cache");
        localStorage.removeItem("lisco_mech_custody_cache");
      } catch {
        // ignore storage errors
      }
      toast.success("Signed out");
    } catch {
      // still redirect to login so the mechanic can re-authenticate
    } finally {
      window.location.replace("/login");
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col overflow-x-hidden bg-zinc-50 pb-20 text-zinc-950">
      {isPending && (
        <div
          aria-label="Navigating"
          className="fixed inset-x-0 top-0 z-50 h-0.5 bg-blue-200"
        >
          <div className="h-full w-1/2 animate-pulse bg-blue-700" />
        </div>
      )}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-zinc-200 bg-white px-3">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-blue-700 text-white">
            <Package className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold leading-tight text-zinc-950">
              {user.name}
            </p>
            <p className="truncate font-mono text-[11px] tabular-nums text-zinc-500">
              {user.empCode || "MECHANIC"} • My Assigned Parts
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <NotificationBell endpoint="/api/mechanic/notifications" />
          <button
            type="button"
            disabled={loggingOut}
            onClick={() => void handleLogout()}
            aria-label="Sign out"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>{loggingOut ? "..." : "Logout"}</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 space-y-4">{children}</main>

      <nav
        aria-label="Mechanic bottom navigation"
        className="fixed bottom-0 left-1/2 z-40 grid w-full max-w-md -translate-x-1/2 grid-cols-2 border-t border-zinc-200 bg-white"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = pathname === tab.href;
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
                "flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                active
                  ? "text-blue-700 bg-blue-50/70"
                  : loadingThis
                  ? "text-blue-600 bg-blue-50/40"
                  : "text-zinc-600 hover:text-zinc-950"
              )}
            >
              <Icon className={cn("h-5 w-5", loadingThis && "animate-pulse")} />
              <span>{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
