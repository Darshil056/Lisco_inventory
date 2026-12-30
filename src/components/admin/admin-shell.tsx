"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  Barcode,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { BarcodeScanner } from "@/components/admin/barcode-scanner";
import { StatusBadge } from "@/components/status-badge";
import type { SessionPayload } from "@/lib/session";

const NAV_GROUPS = [
  {
    label: "Warehouse Operations",
    items: [
      { href: "/admin/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/admin/inventory/scanner", label: "Scan Hub", icon: Barcode },
      { href: "/admin/inventory/incoming", label: "Box Intake", icon: PackagePlus },
      { href: "/admin/transfers", label: "WH Transfers", icon: ArrowLeftRight },
    ],
  },
  {
    label: "Fulfillment & Field",
    items: [
      { href: "/admin/orders", label: "Medusa Orders", icon: ShoppingCart },
      { href: "/admin/mechanics/requests", label: "Mech Requests", icon: Wrench },
      { href: "/admin/mechanics/returns", label: "Mech Returns", icon: ClipboardCheck },
      { href: "/admin/invoices", label: "GST Invoices", icon: FileText },
    ],
  },
  {
    label: "Governance",
    items: [
      { href: "/admin/reports", label: "Reports", icon: BarChart3 },
      { href: "/admin/settings", label: "Settings & Sync", icon: Settings },
    ],
  },
];

const MOBILE_ADMIN_TABS = [
  { href: "/admin/dashboard", label: "Home", icon: Home },
  { href: "/admin/inventory/scanner", label: "Scan", icon: Barcode },
  { href: "/admin/orders", label: "Orders", icon: ShoppingCart },
  { href: "/admin/transfers", label: "Transfers", icon: ArrowLeftRight },
  { href: "/admin/invoices", label: "Invoices", icon: FileText },
];

interface QuickScanBox {
  id: string;
  barcode: string;
  initialQty: number;
  availableQty: number;
  reservedMechanicQty: number;
  reservedOrderQty: number;
  inTransitQty: number;
  soldQty: number;
  damagedQty: number;
  status: string;
  lotNo: string | null;
  warehouse: { code: string; name: string };
  product: { sku: string; title: string };
}

export function AdminShell({
  user,
  children,
}: {
  user: SessionPayload;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  // Global Quick Scan modal state
  const [quickScanOpen, setQuickScanOpen] = useState(false);
  const [quickLoading, setQuickLoading] = useState(false);
  const [quickBox, setQuickBox] = useState<QuickScanBox | null>(null);
  const [quickMode, setQuickMode] = useState<"ADD" | "REMOVE" | "SET_EXACT">("ADD");
  const [quickValue, setQuickValue] = useState(1);
  const [quickReason, setQuickReason] = useState("");
  const [quickBusy, setQuickBusy] = useState(false);

  useEffect(() => {
    setPendingHref(null);
  }, [pathname]);

  function navigateTo(href: string, onNavigate?: () => void) {
    onNavigate?.();
    if (href === pathname) return;
    setPendingHref(href);
    startTransition(() => {
      router.push(href);
    });
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    toast.success("Signed out");
    window.location.assign("/login");
  }

  async function handleQuickLookup(barcode: string) {
    setQuickLoading(true);
    try {
      const res = await fetch(
        `/api/boxes/scan?barcode=${encodeURIComponent(barcode)}`,
        { cache: "no-store" }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Unknown box barcode");
      setQuickBox(json.box);
      setQuickMode("ADD");
      setQuickValue(1);
      setQuickReason("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Scan failed");
      setQuickBox(null);
    } finally {
      setQuickLoading(false);
    }
  }

  async function handleQuickAdjust(e: React.FormEvent) {
    e.preventDefault();
    if (!quickBox) return;
    setQuickBusy(true);
    try {
      const res = await fetch("/api/boxes/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "ADJUST_STOCK",
          boxId: quickBox.id,
          mode: quickMode,
          ...(quickMode === "SET_EXACT"
            ? { targetAvailableQty: quickValue }
            : { qty: quickValue }),
          reason: quickReason,
          idempotencyKey: `qadj-${quickBox.id}-${Date.now()}`,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Stock adjustment failed");
      toast.success(
        `Adjusted ${quickBox.barcode}: Available = ${json.box.availableQty}`
      );
      await handleQuickLookup(quickBox.barcode);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Adjustment failed");
    } finally {
      setQuickBusy(false);
    }
  }

  const navContent = (onNavigate?: () => void) => (
    <div className="flex flex-1 flex-col justify-between py-4">
      <div className="space-y-5 px-2.5">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            {!collapsed && (
              <p className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                {group.label}
              </p>
            )}
            <div className="space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                const loadingThis = isPending && pendingHref === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      navigateTo(item.href, onNavigate);
                    }}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                      active
                        ? "bg-blue-700 text-white"
                        : loadingThis
                        ? "bg-blue-50 text-blue-700"
                        : "text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
                    )}
                    title={item.label}
                  >
                    <Icon
                      className={cn("h-4 w-4 shrink-0", loadingThis && "animate-pulse")}
                    />
                    {!collapsed && (
                      <span className="truncate">
                        {item.label}
                        {loadingThis ? "…" : ""}
                      </span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="border-t border-zinc-200 px-2.5 pt-3">
        <button
          type="button"
          onClick={handleLogout}
          className="flex min-h-11 w-full items-center gap-3 rounded-md px-2.5 text-sm font-medium text-zinc-700 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-zinc-50 text-zinc-950">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "no-print hidden shrink-0 flex-col border-r border-zinc-200 bg-white transition-all md:flex",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-zinc-200 px-3">
          {!collapsed && (
            <Link
              href="/admin/dashboard"
              className="flex items-center gap-2 font-semibold tracking-tight text-zinc-950"
            >
              <span className="flex h-7 w-7 items-center justify-center rounded-md bg-blue-700 text-xs font-bold text-white">
                L
              </span>
              <span className="text-sm">Lisco Ops CRM</span>
            </Link>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label="Toggle sidebar"
            className="flex h-9 w-9 items-center justify-center rounded-md text-zinc-600 hover:bg-zinc-100"
          >
            {collapsed ? (
              <PanelLeftOpen className="h-4 w-4" />
            ) : (
              <PanelLeftClose className="h-4 w-4" />
            )}
          </button>
        </div>
        {navContent()}
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {isPending && (
          <div
            aria-label="Navigating"
            className="no-print fixed inset-x-0 top-0 z-50 h-0.5 bg-blue-200"
          >
            <div className="h-full w-1/2 animate-pulse bg-blue-700" />
          </div>
        )}
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200 bg-white px-3 sm:px-6">
          <div className="flex items-center gap-2">
            <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
              <SheetTrigger asChild>
                <button
                  type="button"
                  aria-label="Open navigation menu"
                  className="flex h-11 w-11 items-center justify-center rounded-md border border-zinc-200 text-zinc-700 hover:bg-zinc-100 md:hidden"
                >
                  <Menu className="h-5 w-5" />
                </button>
              </SheetTrigger>
              <SheetContent side="left" className="w-72 p-0">
                <SheetHeader className="border-b border-zinc-200 px-4 py-3 text-left">
                  <SheetTitle className="text-base">Lisco Operations</SheetTitle>
                </SheetHeader>
                {navContent(() => setMobileOpen(false))}
              </SheetContent>
            </Sheet>

            <button
              type="button"
              onClick={() => setQuickScanOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <Barcode className="h-4 w-4" />
              <span>Quick Scan</span>
            </button>

            <Link
              href="/admin/inventory/scanner"
              className="hidden sm:inline-flex min-h-11 items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 text-xs font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <span>Scan Hub</span>
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium text-zinc-900">{user.name}</p>
              <p className="text-[11px] text-zinc-500">{user.email}</p>
            </div>
            <span className="hidden sm:inline-flex">
              <StatusBadge status={user.role} />
            </span>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Logout"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              <span>Logout</span>
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] flex-1 p-4 pb-24 sm:p-6 md:pb-6">
          {children}
        </main>

        {/* Mobile Bottom Quick-Action Bar (<768px) */}
        <nav
          aria-label="Mobile admin quick navigation"
          className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-zinc-200 bg-white md:hidden"
        >
          {MOBILE_ADMIN_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = pathname === tab.href;
            const loadingThis = isPending && pendingHref === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTo(tab.href);
                }}
                className={cn(
                  "flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                  active
                    ? "bg-blue-50/70 text-blue-700"
                    : loadingThis
                    ? "bg-blue-50/40 text-blue-600"
                    : "text-zinc-600 hover:text-zinc-950"
                )}
              >
                <Icon className={cn("h-4 w-4", loadingThis && "animate-pulse")} />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      {/* Global Quick Scan & Inline Stock Adjust Dialog */}
      <Dialog open={quickScanOpen} onOpenChange={setQuickScanOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-xl overflow-y-auto p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Barcode className="h-4 w-4 text-blue-700" />
              Global Quick Box Scan &amp; Stock Adjust
            </DialogTitle>
            <DialogDescription className="text-xs">
              Scan any <span className="font-mono">BX-...</span> barcode or QR link to inspect live counts or adjust shelf stock without leaving your current page.
            </DialogDescription>
          </DialogHeader>

          <BarcodeScanner
            autoFocus
            loading={quickLoading}
            onScan={(code) => void handleQuickLookup(code)}
          />

          {quickBox && (
            <div className="space-y-4 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-base font-bold">
                      {quickBox.barcode}
                    </span>
                    <StatusBadge status={quickBox.status} />
                  </div>
                  <p className="text-xs font-medium text-zinc-800">
                    <span className="font-mono font-semibold">
                      {quickBox.product.sku}
                    </span>{" "}
                    — {quickBox.product.title}
                  </p>
                  <p className="text-[11px] text-zinc-500">
                    WH: <span className="font-mono">{quickBox.warehouse.code}</span>
                    {quickBox.lotNo ? ` • Lot: ${quickBox.lotNo}` : ""}
                  </p>
                </div>

                <Link
                  href={`/admin/inventory/scanner?barcode=${encodeURIComponent(
                    quickBox.barcode
                  )}`}
                  onClick={() => setQuickScanOpen(false)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                >
                  Open Full Scan Hub
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>

              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 font-mono text-xs tabular-nums">
                {[
                  { label: "Init", val: quickBox.initialQty, cls: "text-zinc-900" },
                  { label: "Avail", val: quickBox.availableQty, cls: "text-emerald-700" },
                  { label: "Mech", val: quickBox.reservedMechanicQty, cls: "text-amber-700" },
                  { label: "Order", val: quickBox.reservedOrderQty, cls: "text-sky-700" },
                  { label: "Transit", val: quickBox.inTransitQty, cls: "text-violet-700" },
                  { label: "Sold", val: quickBox.soldQty, cls: "text-indigo-700" },
                  { label: "Dmg", val: quickBox.damagedQty, cls: "text-rose-700" },
                ].map((b) => (
                  <div
                    key={b.label}
                    className="rounded border border-zinc-200 bg-white p-2 text-center"
                  >
                    <span className="block text-[10px] text-zinc-500">{b.label}</span>
                    <strong className={b.cls}>{b.val}</strong>
                  </div>
                ))}
              </div>

              {quickBox.status !== "IN_TRANSIT" && (
                <form
                  onSubmit={handleQuickAdjust}
                  className="space-y-2.5 border-t border-zinc-200 pt-3"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-zinc-800">
                      <SlidersHorizontal className="h-3.5 w-3.5 text-blue-700" />
                      Quick Stock Adjust
                    </span>
                    <span className="font-mono tabular-nums text-zinc-600">
                      {quickBox.availableQty} →{" "}
                      <strong>
                        {quickMode === "ADD"
                          ? quickBox.availableQty + Math.max(0, quickValue)
                          : quickMode === "REMOVE"
                          ? Math.max(0, quickBox.availableQty - Math.max(0, quickValue))
                          : Math.max(0, quickValue)}
                      </strong>
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={quickMode}
                      onChange={(e) => {
                        const mode = e.target.value as
                          | "ADD"
                          | "REMOVE"
                          | "SET_EXACT";
                        setQuickMode(mode);
                        setQuickValue(
                          mode === "SET_EXACT" ? quickBox.availableQty : 1
                        );
                      }}
                      aria-label="Quick Adjust Mode"
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-2.5 text-base font-medium sm:text-xs"
                    >
                      <option value="ADD">ADD (+)</option>
                      <option value="REMOVE">REMOVE (-)</option>
                      <option value="SET_EXACT">SET EXACT</option>
                    </select>
                    <input
                      required
                      type="number"
                      min={quickMode === "SET_EXACT" ? 0 : 1}
                      max={
                        quickMode === "REMOVE" ? quickBox.availableQty : 10000
                      }
                      value={quickValue}
                      onChange={(e) => setQuickValue(Number(e.target.value))}
                      aria-label="Quick Adjust Qty"
                      className="min-h-11 rounded-md border border-zinc-300 bg-white px-2.5 font-mono text-base tabular-nums sm:text-sm"
                    />
                  </div>
                  <input
                    required
                    minLength={3}
                    value={quickReason}
                    onChange={(e) => setQuickReason(e.target.value)}
                    placeholder="Reason for stock adjustment (min 3 chars)"
                    aria-label="Quick Adjust Reason"
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={quickBusy}
                    className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {quickBusy ? "Adjusting..." : "Apply Quick Stock Change"}
                  </button>
                </form>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
