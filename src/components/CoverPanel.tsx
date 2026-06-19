"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Image as ImageIcon,
  Loader2,
  Shuffle,
  Sparkles,
  Download,
  AlertCircle,
  ChevronDown,
  Check,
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

type Style = { id: string; name: string; description: string };
type CoverAspect = "auto" | "4:3" | "3:4";
type ResolvedCoverAspect = Exclude<CoverAspect, "auto">;

const ASPECT_OPTIONS: { value: CoverAspect; label: string; short: string }[] = [
  { value: "auto", label: "自动（按成片方向）", short: "自动" },
  { value: "4:3", label: "横版 4:3", short: "4:3" },
  { value: "3:4", label: "竖版 3:4", short: "3:4" },
];

/**
 * 轻量下拉：触发器 + 弹出层，外部点击自动关闭
 */
function Dropdown({
  trigger,
  open,
  onOpenChange,
  align = "right",
  width = 220,
  children,
}: {
  trigger: ReactNode;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  align?: "left" | "right";
  width?: number;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        onOpenChange(false);
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === "Escape") onOpenChange(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onEsc);
    };
  }, [open, onOpenChange]);

  return (
    <div ref={wrapRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-ink-100 hover:border-white/20 hover:bg-white/[0.08]"
      >
        {trigger}
        <ChevronDown
          className={cn("size-3 transition-transform", open && "rotate-180")}
        />
      </button>
      {open && (
        <div
          style={{ minWidth: width }}
          className={cn(
            "absolute z-50 mt-1.5 rounded-xl border border-white/10 bg-zinc-900/95 backdrop-blur shadow-xl shadow-black/40 overflow-hidden",
            align === "right" ? "right-0" : "left-0"
          )}
        >
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * 封面生成面板
 * - 从成片首帧 + 艺术字生成封面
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
  const [aspect, setAspect] = useState<CoverAspect>("auto");
  const [generatedAspect, setGeneratedAspect] =
    useState<ResolvedCoverAspect>("4:3");
  const [aspectOpen, setAspectOpen] = useState(false);
  const [templateOpen, setTemplateOpen] = useState(false);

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
        if (data.ok && data.styles) {
          setStyles(data.styles);
          setStyleId((current) => current ?? data.styles?.[0]?.id ?? null);
          setStyleName((current) => current ?? data.styles?.[0]?.name ?? null);
        }
      })
      .catch(() => {});
  }, []);

  async function generate(pickRandom = false) {
    if (!text.trim()) {
      setError("请输入封面文字");
      return;
    }
    // 仅「自动比例」依赖成片；4:3 / 3:4 可黑底合成
    if (aspect === "auto" && !videoUrl) {
      setError("自动比例需要数字人成片，请先合成或选择 4:3 / 3:4");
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
          // 仅在有 videoUrl 时传；后端按需走黑底分支
          ...(videoUrl ? { videoUrl } : {}),
          text: text.trim(),
          styleId: useStyleId,
          aspect,
        }),
      });
      const data = (await r.json()) as {
        ok: boolean;
        coverUrl?: string;
        styleId?: string;
        styleName?: string;
        aspect?: ResolvedCoverAspect;
        error?: string;
      };
      if (!data.ok) throw new Error(data.error || "生成失败");
      onChange(data.coverUrl ?? null);
      setStyleId(data.styleId ?? null);
      setStyleName(data.styleName ?? null);
      if (data.aspect) setGeneratedAspect(data.aspect);
    } catch (e) {
      setError(e instanceof Error ? e.message : "生成失败");
    } finally {
      setLoading(false);
    }
  }

  const currentAspect =
    ASPECT_OPTIONS.find((o) => o.value === aspect) ?? ASPECT_OPTIONS[0];
  const currentStyle = styles.find((s) => s.id === styleId);
  // 当前应当预览的比例：未生成时跟随用户当前 aspect，生成后使用服务端正向值
  const previewAspect: ResolvedCoverAspect = coverUrl
    ? generatedAspect
    : aspect === "auto"
      ? "3:4"
      : aspect;
  // 自动比例且无成片：按钮禁用；其它情况可点（黑底）
  const needVideo = aspect === "auto" && !videoUrl;

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-3 animate-rise">
      {/* 标题 + 右上角画面比例下拉 */}
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-zinc-50">封面生成</h3>
        <Dropdown
          open={aspectOpen}
          onOpenChange={setAspectOpen}
          align="right"
          width={180}
          trigger={
            <span className="inline-flex items-center gap-1">
              <span className="text-ink-400">比例</span>
              <span className="text-zinc-50 tabular-nums">
                {currentAspect.short}
              </span>
            </span>
          }
        >
          {ASPECT_OPTIONS.map((opt) => {
            const active = opt.value === aspect;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  setAspect(opt.value);
                  setAspectOpen(false);
                }}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs transition",
                  active
                    ? "bg-iris-500/15 text-zinc-50"
                    : "text-ink-100 hover:bg-white/[0.06]"
                )}
              >
                <span>{opt.label}</span>
                {active && <Check className="size-3.5 text-iris-300" />}
              </button>
            );
          })}
        </Dropdown>
      </div>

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

      {/* 封面模板下拉 */}
      {styles.length > 0 && (
        <div>
          <label className="text-[11px] uppercase tracking-wider text-ink-300">
            封面模板
          </label>
          <div className="mt-1.5">
            <Dropdown
              open={templateOpen}
              onOpenChange={setTemplateOpen}
              align="left"
              width={260}
              trigger={
                <span className="inline-flex items-center gap-2 max-w-[200px]">
                  <span className="text-ink-400">模板</span>
                  <span className="text-zinc-50 truncate">
                    {currentStyle?.name ?? styles[0]?.name ?? "选择模板"}
                  </span>
                </span>
              }
            >
              <div className="max-h-64 overflow-y-auto py-1">
                {styles.map((s) => {
                  const active = s.id === styleId;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setStyleId(s.id);
                        setStyleName(s.name);
                        setTemplateOpen(false);
                      }}
                      className={cn(
                        "w-full flex items-start gap-2 px-3 py-2 text-left transition",
                        active
                          ? "bg-iris-500/15"
                          : "hover:bg-white/[0.06]"
                      )}
                    >
                      <div className="flex-1 min-w-0">
                        <div
                          className={cn(
                            "text-xs",
                            active ? "text-zinc-50" : "text-ink-100"
                          )}
                        >
                          {s.name}
                        </div>
                        <div className="mt-0.5 text-[10px] leading-relaxed text-ink-400">
                          {s.description}
                        </div>
                      </div>
                      {active && (
                        <Check className="size-3.5 text-iris-300 mt-0.5 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            </Dropdown>
          </div>
        </div>
      )}

      {/* 操作按钮 */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => generate(true)}
          disabled={loading || needVideo}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition",
            "bg-white/5 border border-white/10 text-ink-100 hover:border-iris-400/40 hover:text-zinc-50",
            (loading || needVideo) && "opacity-50 cursor-not-allowed"
          )}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Shuffle className="size-3.5" />
          )}
          随机模板
        </button>
        <button
          type="button"
          onClick={() => generate(false)}
          disabled={loading || needVideo}
          className={cn(
            "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition",
            "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow",
            (loading || needVideo) && "opacity-50 cursor-not-allowed"
          )}
        >
          {loading ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <Sparkles className="size-3.5" />
          )}
          使用此模板
        </button>
      </div>
      {needVideo && (
        <p className="text-[10px] text-ink-400">
          自动比例需要数字人成片；可切换到 4:3 / 3:4 立即生成。
        </p>
      )}

      {error && (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/5 p-2.5 text-[11px] text-rose-200/90 inline-flex items-start gap-1.5">
          <AlertCircle className="size-3 mt-0.5 shrink-0" />
          <div className="flex-1">{error}</div>
        </div>
      )}

      {/* 预览 */}
      <div className="rounded-xl border border-white/10 bg-black/30 p-2.5 space-y-2">
        <div className="flex items-center justify-between text-[11px] text-ink-300">
          <span className="inline-flex items-center gap-1">
            <ImageIcon className="size-3" />
            封面预览
            {styleName ? ` · ${styleName}` : ""}
            {!coverUrl ? ` · ${previewAspect === "4:3" ? "横版 4:3" : "竖版 3:4"}（黑底占位）` : ""}
          </span>
          {coverUrl && (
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
          )}
        </div>
        <div
          className={cn(
            "rounded-md overflow-hidden bg-black mx-auto",
            previewAspect === "4:3" ? "aspect-[4/3] w-56" : "aspect-[3/4] w-40"
          )}
        >
          {coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- dynamic local preview thumbnail
            <img
              src={coverUrl}
              alt="封面"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full grid place-items-center text-[10px] text-ink-500">
              黑底预览
            </div>
          )}
        </div>
        {coverUrl ? (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="block w-full text-[11px] text-ink-400 hover:text-ink-200"
          >
            移除封面
          </button>
        ) : (
          <p className="text-[10px] text-ink-400 text-center">
            点击"使用此模板"或"随机模板"立即生成
          </p>
        )}
      </div>
    </div>
  );
}
