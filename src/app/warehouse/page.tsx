"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  ChevronRight,
  ClipboardCheck,
  TrendingUp,
  Wrench,
} from "lucide-react";

interface WarehouseSummary {
  availableUnits: number;
  activeBoxes: number;
  withMechanicsUnits: number;
  pendingAckDrafts: number;
  activeMechDrafts: number;
  soldUnits: number;
  movesToday: number;
}

export default function WarehouseHomePage() {
  const [summary, setSummary] = useState<WarehouseSummary | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/warehouse/summary", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data) setSummary(data);
      })
      .catch(() => {
        // leave summary blank on transient error
      });
    return () => {
      active = false;
    };
  }, []);

  const fmt = (n: number | undefined) => (summary ? n ?? 0 : "—");

  return (
    <div className="space-y-5 pt-1">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-zinc-950">
          Warehouse
        </h1>
        <p className="mt-0.5 text-sm text-zinc-600">
          What you have, what is with mechanics, what is sold.
        </p>
      </div>

      {/* KPI Summary Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <Link
          href="/warehouse/details"
          className="group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs transition hover:border-emerald-300"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              In Stock
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
              <Boxes className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold leading-none tabular-nums text-emerald-700">
            {fmt(summary?.availableUnits)}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500">
            {summary
              ? `${summary.activeBoxes} active box${summary.activeBoxes === 1 ? "" : "es"}`
              : "Loading..."}
          </p>
        </Link>

        <Link
          href="/warehouse/mechanics"
          className="group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs transition hover:border-amber-300"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              With Mechanics
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
              <Wrench className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold leading-none tabular-nums text-amber-700">
            {fmt(summary?.withMechanicsUnits)}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500">
            {summary
              ? `${summary.pendingAckDrafts} waiting for mechanic`
              : "Loading..."}
          </p>
        </Link>

        <Link
          href="/warehouse/mechanics"
          className="group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs transition hover:border-blue-300"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Open Handovers
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
              <ClipboardCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold leading-none tabular-nums text-blue-700">
            {fmt(summary?.activeMechDrafts)}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500">
            Ready to edit or bill
          </p>
        </Link>

        <Link
          href="/warehouse/details"
          className="group flex flex-col justify-between rounded-2xl border border-zinc-200 bg-white p-3.5 shadow-xs transition hover:border-slate-300"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Sold
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-2 font-mono text-3xl font-bold leading-none tabular-nums text-slate-800">
            {fmt(summary?.soldUnits)}
          </p>
          <p className="mt-1.5 text-xs text-zinc-500">
            {summary
              ? `${summary.movesToday} move${summary.movesToday === 1 ? "" : "s"} today`
              : "Loading..."}
          </p>
        </Link>
      </div>

      {/* Quick Actions */}
      <div className="space-y-2.5">
        <p className="px-0.5 text-xs font-semibold uppercase tracking-wide text-zinc-500">
          What do you want to do?
        </p>

        <Link
          href="/warehouse/in"
          className="flex min-h-20 w-full items-center gap-3.5 rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs transition hover:border-emerald-400 hover:bg-emerald-50/40 active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white">
            <ArrowDownToLine className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold text-zinc-950">Stock In</p>
            <p className="text-sm text-zinc-500">
              Enter purchase bill, boxes and product details
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
        </Link>

        <Link
          href="/warehouse/out"
          className="flex min-h-20 w-full items-center gap-3.5 rounded-2xl border border-blue-200 bg-white p-4 shadow-xs transition hover:border-blue-400 hover:bg-blue-50/40 active:scale-[0.99]"
        >
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white">
            <ArrowUpFromLine className="h-6 w-6" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold text-zinc-950">
              Stock Out / Hand Over
            </p>
            <p className="text-sm text-zinc-500">
              Send boxes against an invoice or to a mechanic
            </p>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-zinc-400" />
        </Link>
      </div>
    </div>
  );
}
