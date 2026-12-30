"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  ArrowLeftRight,
  BarChart3,
  Barcode,
  ChevronDown,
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
import { AdminSessionProvider } from "@/components/admin/admin-session-context";
import { StatusBadge } from "@/components/status-badge";
import type { SessionPayload } from "@/lib/session";

const OPERATOR_HIDDEN_ROUTES = new Set([
  "/admin/invoices",
  "/admin/reports",
  "/admin/settings",
]);

const NAV_GROUPS = [
  {
    label: "Stock & Warehouse",
    items: [
      { href: "/admin/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/admin/inventory/scanner", label: "Scan Box", icon: Barcode },
      { href: "/admin/inventory/incoming", label: "Receive Stock", icon: PackagePlus },
      { href: "/admin/transfers", label: "Warehouse Transfers", icon: ArrowLeftRight },
    ],
  },
  {
    label: "Orders & Field Team",
    items: [
      { href: "/admin/orders", label: "Customer Orders", icon: ShoppingCart },
      { href: "/admin/mechanics/requests", label: "Part Requests", icon: Wrench },
      { href: "/admin/mechanics/returns", label: "Part Returns", icon: ClipboardCheck },
      { href: "/admin/invoices", label: "GST Invoices", icon: FileText },
    ],
  },
  {
    label: "Reports & Setup",
    items: [
      { href: "/admin/reports", label: "Reports", icon: BarChart3 },
      { href: "/admin/settings", label: "Settings", icon: Settings },
    ],
  },
];

const MOBILE_MANAGER_TABS = [
  { href: "/admin/dashboard", label: "Home", icon: Home },
  { href: "/admin/inventory/scanner", label: "Scan", icon: Barcode },
  { href: "/admin/orders", label: "Orders", icon: ShoppingCart },
  { href: "/admin/transfers", label: "Transfers", icon: ArrowLeftRight },
  { href: "/admin/invoices", label: "Invoices", icon: FileText },
];

const MOBILE_OPERATOR_TABS = [
  { href: "/admin/dashboard", label: "Home", icon: Home },
  { href: "/admin/inventory/scanner", label: "Scan", icon: Barcode },
  { href: "/admin/inventory/incoming", label: "Intake", icon: PackagePlus },
  { href: "/admin/transfers", label: "Transfers", icon: ArrowLeftRight },
  { href: "/admin/orders", label: "Orders", icon: ShoppingCart },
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

function getUserInitials(name: string): string {
  const cleaned = name.replace(/\(.*?\)/g, "").trim();
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getFriendlyRoleLabel(role: string): string {
  const map: Record<string, string> = {
    SUPER_ADMIN: "Super Admin",
    WAREHOUSE_MANAGER: "Warehouse Manager",
    INVENTORY_OPERATOR: "Warehouse Operator",
    MECHANIC: "Mechanic",
  };
  return map[role] ?? role.replace(/_/g, " ");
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
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    if (profileOpen) {
      document.addEventListener("mousedown", handleOutside);
      return () => document.removeEventListener("mousedown", handleOutside);
    }
  }, [profileOpen]);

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
        `Updated ${quickBox.barcode}: In Stock = ${json.box.availableQty}`
      );
      await handleQuickLookup(quickBox.barcode);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Adjustment failed");
    } finally {
      setQuickBusy(false);
    }
  }

  const isOperator = user.role === "INVENTORY_OPERATOR";
  const isSuperAdmin = user.role === "SUPER_ADMIN";
  const scopedWarehouseCode = isSuperAdmin ? null : user.defaultWarehouseCode || null;
  const warehouseScopeLabel = scopedWarehouseCode
    ? `${scopedWarehouseCode} ONLY`
    : "ALL WAREHOUSES";
  const mobileTabs = isOperator ? MOBILE_OPERATOR_TABS : MOBILE_MANAGER_TABS;

  const visibleNavGroups = NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) =>
      isOperator ? !OPERATOR_HIDDEN_ROUTES.has(item.href) : true
    ),
  })).filter((group) => group.items.length > 0);

  const navContent = (onNavigate?: () => void) => (
    <div className="flex min-h-0 flex-1 flex-col py-3">
      <div className="flex-1 space-y-5 overflow-y-auto px-2.5">
        {visibleNavGroups.map((group) => (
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

      <div className="shrink-0 border-t border-zinc-200 px-2.5 pt-2.5">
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
    <AdminSessionProvider user={user}>
    <div className="flex min-h-screen w-full overflow-x-hidden bg-zinc-50 text-zinc-950 md:h-screen md:overflow-hidden print:h-auto print:overflow-visible">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "no-print hidden shrink-0 flex-col border-r border-zinc-200 bg-white transition-all md:flex md:h-screen",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-zinc-200 px-3">
          {!collapsed && (
            <Link
              href="/admin/dashboard"
              className="flex items-center px-1"
              aria-label="Lisco Inventory Home"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/lisco-logo.png"
                alt="LISCO"
                className="h-8 w-auto object-contain"
              />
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
      <div className="flex min-w-0 flex-1 flex-col md:h-screen md:overflow-hidden print:h-auto print:overflow-visible">
        {isPending && (
          <div
            aria-label="Navigating"
            className="no-print fixed inset-x-0 top-0 z-50 h-0.5 bg-blue-200"
          >
            <div className="h-full w-1/2 animate-pulse bg-blue-700" />
          </div>
        )}
        <header className="no-print shrink-0 sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-zinc-200 bg-white px-3 sm:px-6">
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
                  <SheetTitle className="flex items-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/lisco-logo.png"
                      alt="LISCO"
                      className="h-8 w-auto object-contain"
                    />
                  </SheetTitle>
                </SheetHeader>
                {navContent(() => setMobileOpen(false))}
              </SheetContent>
            </Sheet>

            <button
              type="button"
              onClick={() => setQuickScanOpen(true)}
              className="inline-flex h-10 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 sm:h-9"
            >
              <Barcode className="h-4 w-4 shrink-0" />
              <span>Quick Scan</span>
            </button>

            <Link
              href="/admin/inventory/scanner"
              className="hidden sm:inline-flex h-9 items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-blue-800 hover:bg-blue-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <span>Scan Box</span>
            </Link>

            <span
              className={cn(
                "inline-flex h-7 items-center rounded-full border px-2.5 text-[10px] font-semibold tracking-wide uppercase",
                scopedWarehouseCode
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
              )}
            >
              {warehouseScopeLabel}
            </span>
          </div>

          <div ref={profileRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setProfileOpen((v) => !v)}
              aria-expanded={profileOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2.5 rounded-lg border border-zinc-200/80 bg-white px-2 py-1.5 text-left transition hover:border-zinc-300 hover:bg-zinc-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
            >
              <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-700">
                {getUserInitials(user.name)}
                <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
              </div>
              <div className="hidden leading-tight sm:block">
                <p className="text-xs font-semibold text-zinc-900">
                  {user.name.replace(/\(.*?\)/g, "").trim()}
                </p>
                <p className="text-[11px] font-medium text-blue-700">
                  {getFriendlyRoleLabel(user.role)}
                </p>
              </div>
              <ChevronDown
                className={cn(
                  "hidden h-3.5 w-3.5 text-zinc-400 transition-transform sm:block",
                  profileOpen && "rotate-180"
                )}
              />
            </button>

            {profileOpen && (
              <div
                role="menu"
                className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-lg"
              >
                <div className="border-b border-zinc-100 bg-zinc-50/70 px-3.5 py-2.5">
                  <p className="truncate text-xs font-semibold text-zinc-900">
                    {user.name}
                  </p>
                  <p className="truncate text-[11px] text-zinc-500">
                    {user.email}
                  </p>
                  <span className="mt-1.5 inline-flex items-center rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                    {getFriendlyRoleLabel(user.role)}
                  </span>
                </div>
                <div className="p-1.5">
                  <Link
                    href="/admin/settings"
                    role="menuitem"
                    onClick={() => setProfileOpen(false)}
                    className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
                  >
                    <Settings className="h-3.5 w-3.5 text-zinc-500" />
                    Settings
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setProfileOpen(false);
                      void handleLogout();
                    }}
                    className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              </div>
            )}
          </div>
        </header>

        <div className="flex-1 md:overflow-y-auto print:overflow-visible">
          <main className="mx-auto w-full max-w-[1400px] p-4 pb-24 sm:p-6 md:pb-6">
            {children}
          </main>
        </div>

        {/* Mobile Bottom Quick-Action Bar (<768px) */}
        <nav
          aria-label="Mobile admin quick navigation"
          className="no-print fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-zinc-200 bg-white md:hidden"
        >
          {mobileTabs.map((tab) => {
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
              Quick Scan &amp; Update Stock
            </DialogTitle>
            <DialogDescription className="text-xs">
              Scan any box barcode or QR label to check live stock counts or update quantities without leaving this page.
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
                    Warehouse: <span className="font-mono">{quickBox.warehouse.code}</span>
                    {quickBox.lotNo ? ` • Batch: ${quickBox.lotNo}` : ""}
                  </p>
                </div>

                <Link
                  href={`/admin/inventory/scanner?barcode=${encodeURIComponent(
                    quickBox.barcode
                  )}`}
                  onClick={() => setQuickScanOpen(false)}
                  className="inline-flex min-h-9 items-center gap-1 rounded-md border border-blue-200 bg-white px-2.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
                >
                  Open Full Scan Page
                  <ExternalLink className="h-3 w-3" />
                </Link>
              </div>

              <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 font-mono text-xs tabular-nums">
                {[
                  { label: "Starting", val: quickBox.initialQty, cls: "text-zinc-900" },
                  { label: "In Stock", val: quickBox.availableQty, cls: "text-emerald-700" },
                  { label: "Mechanic", val: quickBox.reservedMechanicQty, cls: "text-amber-700" },
                  { label: "Order", val: quickBox.reservedOrderQty, cls: "text-sky-700" },
                  { label: "Transit", val: quickBox.inTransitQty, cls: "text-violet-700" },
                  { label: "Sold", val: quickBox.soldQty, cls: "text-indigo-700" },
                  { label: "Damaged", val: quickBox.damagedQty, cls: "text-rose-700" },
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

              {quickBox.status !== "IN_TRANSIT" && !isOperator && (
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
                      <option value="ADD">Add Stock (+)</option>
                      <option value="REMOVE">Remove Stock (-)</option>
                      <option value="SET_EXACT">Set Exact Count</option>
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
                    placeholder="Reason for change (min 3 characters)"
                    aria-label="Quick Adjust Reason"
                    className="min-h-11 w-full rounded-md border border-zinc-300 bg-white px-3 text-base sm:text-xs"
                  />
                  <button
                    type="submit"
                    disabled={quickBusy}
                    className="min-h-11 w-full rounded-md bg-blue-700 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                  >
                    {quickBusy ? "Updating..." : "Save Stock Update"}
                  </button>
                </form>
              )}
              {quickBox.status !== "IN_TRANSIT" && isOperator && (
                <p className="border-t border-zinc-200 pt-3 text-xs text-zinc-500">
                  Stock adjustments require a Warehouse Manager or Super Admin.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
    </AdminSessionProvider>
  );
}
