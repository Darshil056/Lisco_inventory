"use client";

import { Check, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export function StepIndicator({
  steps,
  current,
  onStepClick,
}: {
  steps: string[];
  current: number;
  onStepClick?: (index: number) => void;
}) {
  return (
    <nav aria-label="Steps" className="overflow-x-auto">
      <ol className="flex items-center gap-1.5 whitespace-nowrap pb-1 text-sm">
        {steps.map((label, idx) => {
          const done = idx < current;
          const active = idx === current;
          const content = (
            <span
              className={cn(
                "inline-flex items-center gap-1",
                done
                  ? "font-semibold text-emerald-700"
                  : active
                  ? "font-bold text-blue-700"
                  : "font-medium text-zinc-400"
              )}
            >
              {done ? (
                <Check className="h-4 w-4 shrink-0" />
              ) : (
                <span className="font-mono text-xs">{idx + 1}.</span>
              )}
              {label}
            </span>
          );

          return (
            <li key={label} className="flex items-center gap-1.5">
              {onStepClick && done ? (
                <button
                  type="button"
                  onClick={() => onStepClick(idx)}
                  className="min-h-8 hover:underline"
                >
                  {content}
                </button>
              ) : (
                content
              )}
              {idx < steps.length - 1 && (
                <ChevronRight className="h-4 w-4 shrink-0 text-zinc-300" />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
