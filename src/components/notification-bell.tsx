"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  RefreshCw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { AppNotification } from "@/app/api/warehouse/notifications/route";

export function NotificationBell({ endpoint }: { endpoint: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      setItems(data.notifications || []);
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    void loadNotifications();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadNotifications();
      }
    }, 60000);
    return () => window.clearInterval(timer);
  }, [loadNotifications]);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [open]);

  const storageKey = `lisco_dismissed_notifs_${endpoint}`;
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) setDismissedIds(parsed);
      }
    } catch {
      // ignore storage errors
    }
  }, [storageKey]);

  function dismissNotification(id: string) {
    setDismissedIds((prev) => {
      if (prev.includes(id)) return prev;
      const next = [...prev, id];
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }

  const visibleItems = items.filter((i) => !dismissedIds.includes(i.id));
  const urgentCount = visibleItems.filter((i) => i.severity === "urgent").length;

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => {
            const next = !v;
            if (next) void loadNotifications();
            return next;
          });
        }}
        aria-label={`Notifications (${visibleItems.length} pending)`}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
      >
        <Bell className="h-4 w-4" />
        {visibleItems.length > 0 && (
          <span
            className={cn(
              "absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white tabular-nums",
              urgentCount > 0 ? "bg-rose-600" : "bg-blue-700"
            )}
          >
            {visibleItems.length > 9 ? "9+" : visibleItems.length}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pending actions and notifications"
          className="fixed inset-x-3 top-14 z-50 mx-auto max-w-md overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-zinc-100 bg-zinc-50/80 px-3.5 py-2.5">
            <div>
              <p className="text-xs font-bold text-zinc-950">
                Pending Actions ({visibleItems.length})
              </p>
              <p className="text-[10px] text-zinc-500">
                Remaining reviews &amp; tasks
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadNotifications()}
              disabled={loading}
              aria-label="Refresh notifications"
              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", loading && "animate-spin")}
              />
            </button>
          </div>

          <div className="max-h-80 divide-y divide-zinc-100 overflow-y-auto">
            {visibleItems.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-8 text-center">
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                <p className="text-xs font-medium text-zinc-800">
                  All caught up
                </p>
                <p className="text-[11px] text-zinc-500">
                  No remaining actions or reviews right now.
                </p>
              </div>
            ) : (
              visibleItems.map((item) => {
                const Icon =
                  item.severity === "urgent"
                    ? AlertTriangle
                    : item.severity === "action"
                    ? ClipboardCheck
                    : Clock;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      dismissNotification(item.id);
                      setOpen(false);
                      router.push(item.href);
                    }}
                    className="flex w-full items-start gap-2.5 px-3.5 py-3 text-left transition hover:bg-zinc-50"
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        item.severity === "urgent"
                          ? "bg-rose-50 text-rose-700"
                          : item.severity === "action"
                          ? "bg-blue-50 text-blue-700"
                          : "bg-amber-50 text-amber-700"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-zinc-950">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-zinc-600">
                        {item.message}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
