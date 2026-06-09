"use client";

import { Check, Circle, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type Step = {
  id: string;
  label: string;
  hint?: string;
  status: "pending" | "active" | "done";
};

type Props = {
  steps: Step[];
};

export function StepIndicator({ steps }: Props) {
  return (
    <ol className="space-y-3">
      {steps.map((s, i) => (
        <li key={s.id} className="flex items-start gap-3">
          <div className="flex flex-col items-center">
            <div
              className={cn(
                "size-8 rounded-full grid place-items-center border transition",
                s.status === "done"
                  ? "gradient-iris border-iris-400/50 text-white"
                  : s.status === "active"
                    ? "border-iris-400/60 bg-iris-500/10 text-iris-300"
                    : "border-white/10 bg-white/[0.02] text-ink-400"
              )}
            >
              {s.status === "done" ? (
                <Check className="size-4" />
              ) : s.status === "active" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Circle className="size-3.5" />
              )}
            </div>
            {i < steps.length - 1 && (
              <div
                className={cn(
                  "w-px flex-1 mt-1",
                  s.status === "done" ? "bg-iris-400/50" : "bg-white/8"
                )}
                style={{ minHeight: 18 }}
              />
            )}
          </div>
          <div className="pb-1">
            <div
              className={cn(
                "text-sm font-medium",
                s.status === "pending" ? "text-ink-300" : "text-zinc-50"
              )}
            >
              {s.label}
            </div>
            {s.hint && (
              <div className="text-[11px] text-ink-400 mt-0.5 leading-relaxed">
                {s.hint}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
