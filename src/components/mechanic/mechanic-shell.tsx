"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Briefcase,
  ClipboardList,
  LogOut,
  Package,
  Wifi,
  WifiOff,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import type { SessionPayload } from "@/lib/session";

const TABS = [
  { href: "/mechanic/tickets", label: "Tickets", icon: Wrench },
  { href: "/mechanic/requests", label: "Requests", icon: ClipboardList },
  { href: "/mechanic/custody", label: "My Custody", icon: Briefcase },
];

export function MechanicShell({
  user,
  children,
}: {
  user: SessionPayload;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [online, setOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  useEffect(() => {
    const syncQueue = async () => {
      try {
        const raw = localStorage.getItem("lisco_mech_offline_queue");
        const items: Array<{ id: string; payload: unknown }> = raw
          ? JSON.parse(raw)
          : [];
        setQueuedCount(items.length);
        if (navigator.onLine && items.length > 0) {
          const remaining: typeof items = [];
          for (const item of items) {
            const res = await fetch("/api/mechanic/portal", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(item.payload),
            });
            if (!res.ok && res.status >= 500) {
              remaining.push(item);
            }
          }
          localStorage.setItem(
            "lisco_mech_offline_queue",
            JSON.stringify(remaining)
          );
          setQueuedCount(remaining.length);
          if (items.length - remaining.length > 0) {
            toast.success(
              `Synced ${items.length - remaining.length} offline request(s)`
            );
            router.refresh();
          }
        }
      } catch {
        // ignore storage errors
      }
    };

    setOnline(navigator.onLine);
    void syncQueue();
    const onOnline = () => {
      setOnline(true);
      void syncQueue();
    };
    const onOffline = () => setOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [router]);

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    toast.success("Signed out");
    window.location.assign("/login");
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
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-blue-700 text-white">
            <Package className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold leading-tight text-zinc-950">
              {user.name}
            </p>
            <p className="font-mono text-[11px] tabular-nums text-zinc-500">
              {user.empCode || "MECHANIC"} • Read-Only Bag
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            aria-live="polite"
            className={cn(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
              online
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
            )}
          >
            {online ? (
              <Wifi className="h-3 w-3" />
            ) : (
              <WifiOff className="h-3 w-3" />
            )}
            {online ? "Online" : `Offline (${queuedCount})`}
          </span>

          <button
            type="button"
            onClick={handleLogout}
            aria-label="Sign out"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
          >
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </header>

      <main className="flex-1 p-4 space-y-4">{children}</main>

      <nav
        aria-label="Mechanic bottom navigation"
        className="fixed bottom-0 left-1/2 z-40 grid w-full max-w-md -translate-x-1/2 grid-cols-3 border-t border-zinc-200 bg-white"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = pathname === tab.href;
          const loadingThis = isPending && pendingHref === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              onClick={(e) => {
                e.preventDefault();
                if (tab.href === pathname) return;
                setPendingHref(tab.href);
                startTransition(() => {
                  router.push(tab.href);
                });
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
