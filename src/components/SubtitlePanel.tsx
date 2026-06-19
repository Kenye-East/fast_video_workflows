"use client";

import { Subtitles } from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  enabled: boolean;
  onChange: (enabled: boolean) => void;
  disabled?: boolean;
};

export function SubtitlePanel({ enabled, onChange, disabled }: Props) {
  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <h3 className="text-base font-semibold text-zinc-50">字幕</h3>
      <label
        className={cn(
          "flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 select-none",
          disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
          enabled && "border-iris-400/40 bg-iris-500/5"
        )}
      >
        <input
          type="checkbox"
          checked={enabled}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="accent-iris-500"
        />
        <Subtitles className="size-3.5 text-ink-300" />
        <span className="text-xs text-zinc-100">合成后自动烧录字幕</span>
      </label>
      <p className="text-[11px] leading-relaxed text-ink-400">
        字幕会在数字人成片完成后烧录到底部，和封面一起作为成片后处理。
      </p>
    </div>
  );
}
