"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Loader2, Wand2, Copy, Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const STYLES = [
  { value: "colloquial", label: "口语化", desc: "自然聊天节奏" },
  { value: "drygoods", label: "干货", desc: "强逻辑 / 要点清晰" },
  { value: "empathy", label: "共情", desc: "第一人称故事感" },
  { value: "hook", label: "钩子", desc: "3 秒抓眼球 / 反转" },
] as const;

type Style = (typeof STYLES)[number]["value"];

type Props = {
  originalText: string;
  rewritten: string;
  loading: boolean;
  onRewrite: (style: Style) => Promise<void> | void;
  onChange: (text: string) => void;
};

export function RewritePanel({
  originalText,
  rewritten,
  loading,
  onRewrite,
  onChange,
}: Props) {
  const [style, setStyle] = useState<Style>("colloquial");
  const [copied, setCopied] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [mounted] = useState(() => typeof window !== "undefined");
  const [stylePos, setStylePos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const styleTriggerRef = useRef<HTMLButtonElement | null>(null);
  const styleWrapRef = useRef<HTMLDivElement | null>(null);

  // 打开风格下拉时算坐标；关闭时由下层 `if (!styleOpen) return null` 兜底，避免 setState-in-effect
  useEffect(() => {
    if (!styleOpen) return;
    function recompute() {
      const t = styleTriggerRef.current;
      if (!t) return;
      const r = t.getBoundingClientRect();
      setStylePos({ top: r.bottom + 6, left: r.right - 192, width: 192 });
    }
    recompute();
    window.addEventListener("resize", recompute);
    window.addEventListener("scroll", recompute, true);
    return () => {
      window.removeEventListener("resize", recompute);
      window.removeEventListener("scroll", recompute, true);
    };
  }, [styleOpen]);

  // 点外面关闭
  useEffect(() => {
    if (!styleOpen) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node | null;
      if (!t) return;
      if (styleWrapRef.current?.contains(t)) return;
      const portalRoot = document.getElementById("rewrite-style-portal");
      if (portalRoot?.contains(t)) return;
      setStyleOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setStyleOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [styleOpen]);

  async function copy() {
    if (!rewritten) return;
    try {
      await navigator.clipboard.writeText(rewritten);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // 忽略
    }
  }

  const currentStyle = STYLES.find((s) => s.value === style) ?? STYLES[0];

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-semibold text-zinc-50">仿写改写</h3>
        {/* 风格下拉 —— 放在头部右上角 */}
        <div className="relative shrink-0" ref={styleWrapRef}>
          <button
            ref={styleTriggerRef}
            type="button"
            onClick={() => setStyleOpen((o) => !o)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition",
              "border-white/10 bg-white/[0.04] text-zinc-50 hover:border-iris-400/40 hover:bg-white/[0.06]",
              styleOpen && "border-iris-400/60 bg-white/[0.07]"
            )}
            title="选择改写风格"
          >
            <span className="text-ink-300">风格</span>
            <span>{currentStyle.label}</span>
            <ChevronDown
              className={cn(
                "size-3.5 text-ink-300 transition-transform",
                styleOpen && "rotate-180 text-iris-300"
              )}
            />
          </button>

          {styleOpen && mounted && stylePos &&
            createPortal(
              <div
                id="rewrite-style-portal"
                style={{
                  position: "fixed",
                  top: stylePos.top,
                  left: stylePos.left,
                  width: stylePos.width,
                  zIndex: 9999,
                }}
                className="rounded-xl border border-white/15 bg-zinc-900 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.6),0_0_0_1px_rgba(139,92,246,0.15)] p-1.5 space-y-1"
              >
                {STYLES.map((s) => {
                  const active = style === s.value;
                  return (
                    <button
                      key={s.value}
                      type="button"
                      onClick={() => {
                        setStyle(s.value);
                        setStyleOpen(false);
                      }}
                      className={cn(
                        "w-full text-left rounded-lg px-2.5 py-1.5 transition",
                        active
                          ? "bg-iris-500/15 ring-1 ring-iris-400/30"
                          : "hover:bg-white/[0.06]"
                      )}
                    >
                      <div
                        className={cn(
                          "text-sm font-medium",
                          active ? "text-zinc-50" : "text-ink-100"
                        )}
                      >
                        {s.label}
                      </div>
                      <div className="text-[11px] text-ink-300 mt-0.5">
                        {s.desc}
                      </div>
                    </button>
                  );
                })}
              </div>,
              document.body
            )}
        </div>
      </div>

      {/* 原文 */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs uppercase tracking-wider text-ink-300">
            原始口播
          </span>
          <span className="text-[11px] text-ink-400 tabular-nums">
            {originalText.length} 字
          </span>
        </div>
        <div className="rounded-lg border border-white/8 bg-black/30 p-3 text-sm text-ink-200 max-h-32 overflow-auto whitespace-pre-wrap">
          {originalText || (
            <span className="text-ink-400">尚未转写，解析成功后会自动开始</span>
          )}
        </div>
      </div>

      {/* 改写 */}
      <div>
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs uppercase tracking-wider text-ink-300">
            原创文案（可编辑）
          </span>
          <button
            type="button"
            onClick={copy}
            disabled={!rewritten}
            className="inline-flex items-center gap-1 text-[11px] text-ink-300 hover:text-ink-100 disabled:opacity-40"
          >
            {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
            {copied ? "已复制" : "复制"}
          </button>
        </div>
        <textarea
          value={rewritten}
          onChange={(e) => onChange(e.target.value)}
          placeholder="选择风格后点击「开始改写」…"
          rows={6}
          className="w-full resize-none rounded-lg border border-white/8 bg-black/30 p-3 text-sm text-zinc-50 placeholder:text-ink-400 focus:outline-none focus:border-iris-400/50 focus:ring-2 focus:ring-iris-500/20"
        />
      </div>

      <button
        type="button"
        onClick={() => onRewrite(style)}
        disabled={loading || !originalText.trim()}
        className={cn(
          "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition",
          loading || !originalText.trim()
            ? "bg-white/5 text-ink-400 cursor-not-allowed"
            : "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow"
        )}
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            改写中…
          </>
        ) : (
          <>
            <Wand2 className="size-4" />
            开始改写
          </>
        )}
      </button>
    </div>
  );
}
