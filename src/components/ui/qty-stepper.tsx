"use client";

import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export function QtyStepper({
  value,
  min = 0,
  max = 10000,
  onChange,
  ariaLabel = "Quantity",
  size = "default",
  className,
}: {
  value: number | "";
  min?: number;
  max?: number;
  onChange: (next: number) => void;
  ariaLabel?: string;
  size?: "sm" | "default";
  className?: string;
}) {
  const [draft, setDraft] = useState<string>(value === "" ? "" : String(value));

  useEffect(() => {
    setDraft(value === "" ? "" : String(value));
  }, [value]);

  const numVal = value === "" ? null : value;
  const canDec = numVal === null ? false : numVal > min;
  const canInc = numVal === null ? true : numVal < max;

  const btnCls = size === "sm" ? "h-8 w-8" : "h-9 w-9";
  const inputCls =
    size === "sm" ? "h-8 w-10 text-xs" : "h-9 w-12 text-sm";

  function decrement() {
    const base = numVal ?? min;
    const next = Math.max(min, Math.min(max, base - 1));
    setDraft(String(next));
    onChange(next);
  }

  function increment() {
    const next =
      numVal === null
        ? Math.max(min, Math.min(max, min === 0 ? 1 : min))
        : Math.max(min, Math.min(max, numVal + 1));
    setDraft(String(next));
    onChange(next);
  }

  return (
    <div
      className={cn(
        "inline-flex shrink-0 items-center overflow-hidden rounded-lg border border-zinc-300 bg-white",
        className
      )}
    >
      <button
        type="button"
        onClick={decrement}
        disabled={!canDec}
        aria-label={`Decrease ${ariaLabel}`}
        className={cn(
          btnCls,
          "flex items-center justify-center border-r border-zinc-200 bg-zinc-50 text-zinc-800 transition hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-35"
        )}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>

      <input
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        value={draft}
        aria-label={ariaLabel}
        onChange={(e) => {
          const digitsOnly = e.target.value.replace(/[^0-9]/g, "");
          setDraft(digitsOnly);
          if (digitsOnly === "") return;
          const n = Number(digitsOnly);
          if (!Number.isFinite(n)) return;
          if (n >= min && n <= max) {
            onChange(n);
          }
        }}
        onBlur={() => {
          if (draft === "") {
            if (value !== "") setDraft(String(value));
            return;
          }
          const n = Math.max(min, Math.min(max, Number(draft) || min));
          setDraft(String(n));
          onChange(n);
        }}
        className={cn(
          inputCls,
          "bg-white text-center font-mono font-semibold tabular-nums text-zinc-950 outline-none"
        )}
      />

      <button
        type="button"
        onClick={increment}
        disabled={!canInc}
        aria-label={`Increase ${ariaLabel}`}
        className={cn(
          btnCls,
          "flex items-center justify-center border-l border-zinc-200 bg-zinc-50 text-zinc-800 transition hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-35"
        )}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
