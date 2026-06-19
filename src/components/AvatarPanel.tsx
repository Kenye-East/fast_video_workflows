"use client";

import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Sparkles,
  Subtitles,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  text: string;
  videoFile: File | null;
  audioUrl?: string;
  audioDuration?: number;
  loading: boolean;
  taskId?: string;
  status?: "pending" | "processing" | "done" | "failed";
  progress?: number;
  stageLabel?: string;
  error?: string;
  warning?: string;
  burnSubtitle: boolean;
  onBurnSubtitleChange: (enabled: boolean) => void;
  onSynthesize: (input: { burnSubtitle: boolean }) => Promise<void> | void;
  onPoll?: (taskId: string) => Promise<void> | void;
};

export function AvatarPanel({
  text,
  videoFile,
  audioUrl,
  audioDuration,
  loading,
  taskId,
  status,
  progress,
  stageLabel,
  error,
  warning,
  burnSubtitle,
  onBurnSubtitleChange,
  onSynthesize,
  onPoll,
}: Props) {
  const audioReady = Boolean(audioUrl) && (audioDuration ?? 0) >= 2;
  const canSubmit = Boolean(videoFile) && audioReady && text.trim() && !loading;

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <h3 className="text-base font-semibold text-zinc-50">数字人合成</h3>

      {(loading || status) && (
        <div className="rounded-lg border border-white/8 bg-white/[0.02] p-3 text-xs space-y-2">
          <div className="flex items-center justify-between gap-3 text-ink-200">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              {status === "failed" ? (
                <AlertCircle className="size-3.5 text-rose-400 shrink-0" />
              ) : status === "done" ? (
                <CheckCircle2 className="size-3.5 text-emerald-400 shrink-0" />
              ) : (
                <Loader2 className="size-3.5 animate-spin text-iris-300 shrink-0" />
              )}
              <span className="truncate">
                {status === "done"
                  ? "合成完成"
                  : status === "failed"
                    ? `合成失败${error ? `：${error}` : ""}`
                    : stageLabel || "正在合成"}
              </span>
            </span>
            {taskId && (
              <button
                type="button"
                onClick={() => onPoll?.(taskId)}
                className="shrink-0 text-ink-300 hover:text-ink-100"
              >
                刷新
              </button>
            )}
          </div>
          {status !== "failed" && status !== "done" && (
            <div className="h-1 w-full rounded-full bg-white/5 overflow-hidden">
              <div
                className="h-full gradient-cyan transition-all"
                style={{
                  width:
                    typeof progress === "number"
                      ? `${Math.max(4, Math.min(98, progress))}%`
                      : "18%",
                }}
              />
            </div>
          )}
          {typeof progress === "number" &&
            status !== "done" &&
            status !== "failed" && (
              <div className="text-[11px] text-ink-300 tabular-nums">
                {Math.round(Math.max(0, Math.min(100, progress)))}%
              </div>
            )}
        </div>
      )}

      {(warning || error) && !loading && (
        <p
          className={cn(
            "text-xs",
            error ? "text-rose-400/90" : "text-amber-400/90"
          )}
        >
          {error || warning}
        </p>
      )}

      <label
        className={cn(
          "flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 select-none",
          !audioUrl ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
          burnSubtitle && "border-iris-400/40 bg-iris-500/5"
        )}
      >
        <input
          type="checkbox"
          checked={burnSubtitle}
          disabled={!audioUrl}
          onChange={(e) => onBurnSubtitleChange(e.target.checked)}
          className="accent-iris-500"
        />
        <Subtitles className="size-3.5 text-ink-300" />
        <span className="text-xs text-zinc-100">合成后自动烧录字幕</span>
      </label>

      <button
        type="button"
        onClick={() => onSynthesize({ burnSubtitle })}
        disabled={!canSubmit}
        className={cn(
          "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition",
          !canSubmit
            ? "bg-white/5 text-ink-400 cursor-not-allowed"
            : "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow"
        )}
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            合成中
          </>
        ) : (
          <>
            <Sparkles className="size-4" />
            一键合成口播成片
          </>
        )}
      </button>
    </div>
  );
}
