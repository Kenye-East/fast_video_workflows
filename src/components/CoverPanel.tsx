"use client";

import { useEffect, useRef, useState } from "react";
import {
  Image as ImageIcon,
  Loader2,
  Shuffle,
  Sparkles,
  Download,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  /** 成片 URL（/avatars/xxx.mp4），用于抽帧 */
  videoUrl?: string;
  /** 标题默认填进封面文字 */
  defaultText: string;
  /** 改写后由 LLM 同步生成的封面艺术字（会覆盖 defaultText） */
  coverText?: string;
  /** 选中封面 URL，回传给父级 */
  coverUrl: string | null;
  onChange: (url: string | null) => void;
};

type Style = { id: string; name: string };

/**
 * 封面生成面板
 * - 从成片首帧 + 艺术字生成 1080x1920 竖版封面
 * - 一键随机风格；可重抽
 * - 当前选中封面回传，可与 BGM / 发布一起携带
 */
export function CoverPanel({
  videoUrl,
  defaultText,
  coverText,
  coverUrl,
  onChange,
}: Props) {
  const [styles, setStyles] = useState<Style[]>([]);
  // 默认文字在 mount 时同步（不触发额外 render）
  const [text, setText] = useState(() => coverText?.trim() || defaultText);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [styleId, setStyleId] = useState<string | null>(null);
  const [styleName, setStyleName] = useState<string | null>(null);

  // 改写完成后：仅在用户未手动改过时同步 coverText，避免覆盖编辑
  const userEditedRef = useRef(false);
  useEffect(() => {
    const next = coverText;
    if (!next?.trim()) return;
    if (userEditedRef.current) return;
    setText(next);
  }, [coverText]);

  useEffect(() => {
    fetch("/api/cover")
      .then((r) => r.json())
      .then((data: { ok: boolean; styles?: Style[] }) => {
        if (data.ok && data.styles) setStyles(data.styles);
      })
      .catch(() => {});
  }, []);

  async function generate(pickRandom = false) {
    if (!videoUrl) {
      setError("请先生成数字人成片");
      return;
    }
    if (!text.trim()) {
      setError("请输入封面文字");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      // 随机时：让服务端自选
      const useStyleId = pickRandom
        ? undefined
        : styleId ?? undefined;
      const r = await fetch("/api/cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoUrl,
          text: text.trim(),
          styleId: useStyleId,
        }),
      });
      const data = (await r.json()) as {
        ok: boolean;
        coverUrl?: string;
        styleId?: string;
        styleName?: string;
        error?: string;
      };
      if (!data.ok) throw new Error(data.error || "生成失败");
      onChange(data.coverUrl ?? null);
      setStyleId(data.styleId ?? null);
      setStyleName(data.styleName ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-3 animate-rise">
      <h3 className="text-base font-semibold text-zinc-50">封面生成</h3>

      {/* 文字输入 */}
      <div>
        <label className="text-[11px] uppercase tracking-wider text-ink-300">
          封面文字
        </label>
        <input
          value={text}
          onChange={(e) => {
            userEditedRef.current = true;
            setText(e.target.value);
          }}
          maxLength={20}
          placeholder="一句话点题（≤ 20 字）"
          className="mt-1 w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-zinc-50 placeholder:text-ink-400 outline-none focus:border-iris-400/50"
        />
        <div className="mt-1 text-[10px] text-ink-400 text-right tabular-nums">
          {text.length}/20
        </div>
      </div>

      {/* 风格选择 */}
      {styles.length > 0 && (
        <div>
          <label className="text-[11px] uppercase tracking-wider text-ink-300">
            风格
          </label>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {styles.map((s) => {
              const active = styleId === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setStyleId(active ? null : s.id)}
                  className={cn(
                    "rounded-full border px-2.5 py-1 text-[11px] transition",
                    active
                      ? "border-iris-400/60 bg-iris-500/15 text-zinc-50"
                      : "border-white/10 bg-white/[0.02] text-ink-300 hover:border-white/20"
                  )}
                >
                  {s.name}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 操作按钮 */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => generate(true)}
          disabled={loading || !videoUrl}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition",
            "bg-white/5 border border-white/10 text-ink-100 hover:border-iris-400/40 hover:text-zinc-50",
            (loading || !videoUrl) && "opacity-50 cursor-not-allowed"
          )}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Shuffle className="size-3.5" />
          )}
          随机风格
        </button>
        <button
          type="button"
          onClick={() => generate(false)}
          disabled={loading || !videoUrl || !styleId}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition",
            "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow",
            (loading || !videoUrl || !styleId) && "opacity-50 cursor-not-allowed"
          )}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          用此风格
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/5 p-2.5 text-[11px] text-rose-200/90 inline-flex items-start gap-1.5">
          <AlertCircle className="size-3 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
        </div>
      )}

      {/* 预览 */}
      {coverUrl ? (
        <div className="rounded-xl border border-white/10 bg-black/30 p-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-ink-300">
            <span className="inline-flex items-center gap-1">
              <ImageIcon className="size-3" />
              封面预览{styleName ? ` · ${styleName}` : ""}
            </span>
            <a
              href={coverUrl}
              target="_blank"
              rel="noopener noreferrer"
              download="cover.jpg"
              className="inline-flex items-center gap-1 text-ink-200 hover:text-ink-50"
            >
              <Download className="size-3" />
              下载
            </a>
          </div>
          <div className="aspect-[9/16] w-32 rounded-md overflow-hidden bg-black mx-auto">
            {/* eslint-disable-next-line @next/next/no-img-element -- dynamic local preview thumbnail */}
            <img
              src={coverUrl}
              alt="封面"
              className="w-full h-full object-cover"
            />
          </div>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="block w-full text-[11px] text-ink-400 hover:text-ink-200"
          >
            移除封面
          </button>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[11px] text-ink-400">
          尚未生成封面
        </div>
      )}
    </div>
  );
}
