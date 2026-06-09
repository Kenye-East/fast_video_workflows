"use client";

import { useEffect, useRef, useState } from "react";
import {
  Send,
  Loader2,
  Check,
  X as XIcon,
  AlertCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  videoUrl?: string;
  coverUrl?: string | null;
  bgmUrl?: string | null;
  defaultTitle?: string;
  defaultDesc?: string;
  defaultTags?: string[];
};

const PLATFORMS = [
  { id: "douyin", label: "抖音" },
  { id: "xiaohongshu", label: "小红书" },
  { id: "bilibili", label: "B 站" },
] as const;

type Platform = (typeof PLATFORMS)[number]["id"];

export function PublishPanel({
  videoUrl,
  coverUrl,
  defaultTitle = "",
  defaultDesc = "",
  defaultTags = [],
}: Props) {
  const [title, setTitle] = useState(defaultTitle);
  const [desc, setDesc] = useState(defaultDesc);
  const [tagsRaw, setTagsRaw] = useState(defaultTags.join(", "));
  // 改写完成后同步：仅在用户未编辑过时覆盖，避免抢用户输入
  const titleTouched = useRef(false);
  const descTouched = useRef(false);
  const tagsTouched = useRef(false);
  useEffect(() => {
    if (!titleTouched.current && defaultTitle) setTitle(defaultTitle);
  }, [defaultTitle]);
  useEffect(() => {
    if (!descTouched.current && defaultDesc) setDesc(defaultDesc);
  }, [defaultDesc]);
  useEffect(() => {
    if (!tagsTouched.current && defaultTags.length)
      setTagsRaw(defaultTags.join(", "));
  }, [defaultTags]);
  const [picked, setPicked] = useState<Platform[]>(
    PLATFORMS.map((p) => p.id)
  );
  const [loading, setLoading] = useState(false);
  const [submitMode, setSubmitMode] = useState(false);
  const [result, setResult] = useState<{
    ok: boolean;
    mode: "submit" | "dry-run";
    summary: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  function togglePicked(id: Platform) {
    setPicked((arr) =>
      arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]
    );
  }

  async function handlePublish() {
    if (!videoUrl) {
      setError("请先生成数字人成片");
      return;
    }
    if (!title.trim()) {
      setError("标题不能为空");
      return;
    }
    if (picked.length === 0) {
      setError("至少选择一个平台");
      return;
    }
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const tags = tagsRaw
        .split(/[,，]/)
        .map((s) => s.trim().replace(/^#/, ""))
        .filter(Boolean);
      const r = await fetch("/api/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          videoUrl,
          coverUrl: coverUrl ?? undefined,
          title: title.trim(),
          desc: desc.trim() || undefined,
          tags,
          platforms: picked,
          submit: submitMode,
          confirmPublish: submitMode,
        }),
      });
      const data = (await r.json()) as {
        ok: boolean;
        mode: "submit" | "dry-run";
        summary: string;
        error?: string;
      };
      if (!data.ok) throw new Error(data.error || "发布失败");
      setResult({ ok: true, mode: data.mode, summary: data.summary });
    } catch (e) {
      setError(e instanceof Error ? e.message : "发布失败");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <h3 className="text-base font-semibold text-zinc-50">多平台一键发布</h3>

      {/* 平台选择 */}
      <div className="flex flex-wrap gap-2">
        {PLATFORMS.map((p) => {
          const active = picked.includes(p.id);
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => togglePicked(p.id)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs transition",
                active
                  ? "border-iris-400/60 bg-iris-500/10 text-zinc-50"
                  : "border-white/10 bg-white/[0.02] text-ink-300 hover:border-white/20"
              )}
            >
              {active ? <Check className="inline size-3 mr-1" /> : null}
              {p.label}
            </button>
          );
        })}
      </div>

      {/* 标题 */}
      <div>
        <label className="text-[11px] uppercase tracking-wider text-ink-300">
          标题
        </label>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          placeholder="一句话讲清楚你这期在讲什么"
          className="mt-1 w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-zinc-50 placeholder:text-ink-400 outline-none focus:border-iris-400/50"
        />
      </div>

      {/* 正文 */}
      <div>
        <label className="text-[11px] uppercase tracking-wider text-ink-300">
          正文
        </label>
        <textarea
          value={desc}
          onChange={(e) => {
            descTouched.current = true;
            setDesc(e.target.value);
          }}
          maxLength={2000}
          rows={3}
          placeholder="简介 / 引导关注 / 福利信息（可不填）"
          className="mt-1 w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-zinc-50 placeholder:text-ink-400 outline-none focus:border-iris-400/50 resize-none"
        />
      </div>

      {/* 标签 */}
      <div>
        <label className="text-[11px] uppercase tracking-wider text-ink-300">
          标签（逗号分隔，无需 #）
        </label>
        <input
          value={tagsRaw}
          onChange={(e) => {
            tagsTouched.current = true;
            setTagsRaw(e.target.value);
          }}
          placeholder="口播, 仿写"
          className="mt-1 w-full rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-zinc-50 placeholder:text-ink-400 outline-none focus:border-iris-400/50"
        />
      </div>

      {/* 真实发布二次确认 */}
      <label className="flex items-center gap-2 text-xs cursor-pointer select-none">
        <input
          type="checkbox"
          checked={submitMode}
          onChange={(e) => setSubmitMode(e.target.checked)}
          className="accent-rose-500"
        />
        <span className="text-rose-300">真实发布（按下平台「发布」按钮）</span>
        <span className="text-ink-400">
          {submitMode ? "⚠️ 将真正提交" : "✓ 仅 dry-run"}
        </span>
      </label>

      <button
        type="button"
        onClick={handlePublish}
        disabled={loading || !videoUrl}
        className={cn(
          "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition",
          loading || !videoUrl
            ? "bg-white/5 text-ink-400 cursor-not-allowed"
            : "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow"
        )}
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            {submitMode ? "正在发布…" : "正在准备草稿…"}
          </>
        ) : (
          <>
            <Send className="size-4" />
            {submitMode ? "发布到选中平台" : "准备发布草稿（dry-run）"}
          </>
        )}
      </button>

      {error && (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/5 p-3 text-xs text-rose-200/90 inline-flex items-start gap-2">
          <AlertCircle className="size-3.5 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
          <button
            onClick={() => setError(null)}
            className="text-rose-200/70 hover:text-rose-100"
          >
            <XIcon className="size-3" />
          </button>
        </div>
      )}

      {result && (
        <div
          className={cn(
            "rounded-lg border p-3 text-xs space-y-1",
            result.ok
              ? "border-emerald-400/30 bg-emerald-500/5 text-emerald-100/90"
              : "border-rose-400/30 bg-rose-500/5 text-rose-100/90"
          )}
        >
          <div className="font-medium">
            {result.ok ? "✓ 完成" : "× 失败"} · 模式：{result.mode}
          </div>
          <pre className="whitespace-pre-wrap text-[11px] leading-relaxed text-ink-200 max-h-40 overflow-auto">
            {result.summary}
          </pre>
        </div>
      )}
    </div>
  );
}
