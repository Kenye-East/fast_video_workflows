"use client";

import { useState, type FormEvent } from "react";
import {
  Link2,
  Loader2,
  Sparkles,
  ArrowRight,
  Wand2,
  X,
  FlaskConical,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { extractDouyinUrl } from "@/lib/shareUrl";

type Props = {
  onParse: (url: string) => Promise<void> | void;
  loading?: boolean;
  initialUrl?: string;
  progress?: {
    label: string;
    percent: number;
  } | null;
  onLoadTestVideo?: () => Promise<void> | void;
};

export function LinkInput({
  onParse,
  loading,
  initialUrl = "",
  progress,
  onLoadTestVideo,
}: Props) {
  const [raw, setRaw] = useState(initialUrl);
  const [touched, setTouched] = useState(false);

  // 实时从混合文本里抽出抖音链接
  const extracted = extractDouyinUrl(raw);
  const valid = !!extracted;
  const showError = touched && raw.trim().length > 0 && !valid;
  const normalized = extracted?.url ?? "";
  // 派生：用户输入仍是混合文本（包含 emoji/中文/后缀） → 高亮提示「已自动识别」
  const autoFilled = !!extracted && extracted.kind !== "raw" && raw.trim() !== extracted.url;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setTouched(true);
    if (!extracted) return;
    await onParse(extracted.url);
  }

  function clearAll() {
    setRaw("");
    setTouched(false);
  }

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-2">
      <div
        className={cn(
          "glass rounded-2xl p-2 flex items-start gap-2 flex-wrap transition-all",
          showError
            ? "ring-1 ring-rose-400/40 shadow-[0_0_0_4px_rgba(251,113,133,0.08)]"
            : "focus-within:ring-1 focus-within:ring-iris-400/40 focus-within:shadow-[0_0_0_4px_rgba(139,92,246,0.10)]"
        )}
      >
        <div className="pl-3 py-2 pr-2 text-ink-300 self-center">
          <Link2 className="size-5" />
        </div>
        <input
          type="text"
          inputMode="url"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          onBlur={() => setTouched(true)}
          placeholder="粘贴视频分享链接…"
          disabled={loading}
          className="flex-1 min-w-[160px] h-10 bg-transparent outline-none text-sm md:text-[13px] leading-none placeholder:text-ink-400"
        />
        <div className="flex flex-row items-center gap-1.5 shrink-0 py-1.5 pr-1.5 ml-auto">
          {raw.length > 0 && !loading && (
            <button
              type="button"
              onClick={clearAll}
              className="size-7 grid place-items-center rounded-lg text-ink-300 hover:text-ink-100 hover:bg-white/5"
              aria-label="清空"
              title="清空"
            >
              <X className="size-4" />
            </button>
          )}
          <button
            type="submit"
            disabled={loading || !valid}
            className={cn(
              "shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3.5 md:px-4 py-2 text-xs md:text-sm font-medium transition-all",
              valid && !loading
                ? "gradient-iris text-white hover:brightness-110 active:scale-[0.98] ring-glow"
                : "bg-white/5 text-ink-400 cursor-not-allowed"
            )}
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                处理中
              </>
            ) : (
              <>
                <Sparkles className="size-4" />
                开始解析
                <ArrowRight className="size-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {progress && (
        <div className="rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 text-xs text-ink-200">
          <div className="flex items-center justify-between gap-3">
            <span>{progress.label}</span>
            <span className="tabular-nums text-ink-300">
              {Math.round(progress.percent)}%
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/5">
            <div
              className="h-full gradient-cyan transition-[width] duration-500"
              style={{
                width: `${Math.max(4, Math.min(100, progress.percent))}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* 实时抽取结果提示 */}
      {raw.length > 0 && valid && (
        <div
          className={cn(
            "flex items-center gap-1.5 text-[11px] rounded-lg px-2.5 py-1.5",
            autoFilled
              ? "bg-iris-500/10 border border-iris-400/30 text-iris-200"
              : "bg-white/[0.03] border border-white/8 text-ink-300"
          )}
        >
          <Wand2 className="size-3 shrink-0" />
          <span className="truncate">
            {autoFilled ? "已自动从分享文本中识别：" : "已识别链接："}
            <span className="font-medium text-iris-300">{normalized}</span>
          </span>
          <span className="ml-auto text-[10px] uppercase tracking-wider text-ink-400 shrink-0">
            {extracted?.kind === "short"
              ? "短链"
              : extracted?.kind === "long"
                ? "长链"
                : "URL"}
          </span>
        </div>
      )}

      {showError && (
        <p className="text-xs text-rose-400/90">
          链接格式无效，请粘贴完整的抖音分享文本（短链 / 长链均可）
        </p>
      )}

      {onLoadTestVideo && (
        <button
          type="button"
          onClick={onLoadTestVideo}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/5 px-3 py-1.5 text-xs text-amber-200 hover:border-amber-400/60 hover:bg-amber-400/10 disabled:opacity-40"
        >
          <FlaskConical className="size-3.5" />
          加载测试视频（transcribe_test.mp4）
        </button>
      )}
    </form>
  );
}
