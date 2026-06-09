"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Shuffle,
  Play,
  Pause,
  Volume2,
  Music2,
  Loader2,
  Check,
  ChevronDown,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

type Props = {
  /** 当前选中的 BGM URL，传给上层 */
  selected: string | null;
  onChange: (url: string | null) => void;
};

type BgmItem = { name: string; url: string };

/**
 * BGM 选择面板（下拉菜单样式）
 * - 触发器：胶囊按钮（已选显示 + 选中态 + 箭头）
 * - 弹出层：玻璃质感下拉，列表 + 试听 / 选中
 * - 随机：触发器旁边图标按钮
 */
export function BgmPanel({ selected, onChange }: Props) {
  const [list, setList] = useState<BgmItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** Portal 用：下拉的 fixed 坐标（基于 trigger 的 getBoundingClientRect） */
  const [dropdownPos, setDropdownPos] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  /** SSR / Portal 守卫：仅在客户端渲染下拉 */
  const [mounted] = useState(() => typeof window !== "undefined");

  useEffect(() => {
    let aborted = false;
    fetch("/api/bgm")
      .then((r) => r.json())
      .then((data: { ok: boolean; list?: BgmItem[] }) => {
        if (aborted) return;
        if (data.ok && data.list) setList(data.list);
      })
      .catch(() => {})
      .finally(() => {
        if (!aborted) setLoading(false);
      });
    return () => {
      aborted = true;
    };
  }, []);

  // 同步试听对象
  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new Audio();
      audioRef.current.addEventListener("timeupdate", () => {
        if (audioRef.current) setCurrentTime(audioRef.current.currentTime);
      });
      audioRef.current.addEventListener("loadedmetadata", () => {
        if (audioRef.current) setDuration(audioRef.current.duration);
      });
      audioRef.current.addEventListener("ended", () => {
        setPlaying(null);
        setCurrentTime(0);
      });
    }
  }, []);

  // 打开下拉时算坐标（fixed 定位要 viewport 坐标）
  useEffect(() => {
    if (!open) return;
    function recompute() {
      const t = triggerRef.current;
      if (!t) return;
      const r = t.getBoundingClientRect();
      setDropdownPos({
        top: r.bottom + 8,
        left: r.left,
        width: r.width,
      });
    }
    recompute();
    window.addEventListener("resize", recompute);
    window.addEventListener("scroll", recompute, true);
    return () => {
      window.removeEventListener("resize", recompute);
      window.removeEventListener("scroll", recompute, true);
    };
  }, [open]);

  // 点外面关闭
  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      const t = e.target as Node | null;
      if (!t) return;
      // trigger 内部允许
      if (wrapRef.current?.contains(t)) return;
      // portal 内部（dropdown 自身）也允许
      const portalRoot = document.getElementById("bgm-dropdown-portal");
      if (portalRoot?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function togglePlay(item: BgmItem) {
    const a = audioRef.current!;
    if (playing === item.url) {
      a.pause();
      setPlaying(null);
      return;
    }
    a.src = item.url;
    a.currentTime = 0;
    a.play().catch(() => {});
    setPlaying(item.url);
  }

  function pickRandom() {
    if (list.length === 0) return;
    let next = list[Math.floor(Math.random() * list.length)];
    let guard = 0;
    while (selected && next.url === selected && guard < 4) {
      next = list[Math.floor(Math.random() * list.length)];
      guard++;
    }
    onChange(next.url);
  }

  const selectedName = selected
    ? (list.find((b) => b.url === selected)?.name ??
      decodeURIComponent(selected.split("/").pop() ?? ""))
    : null;

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-3 animate-rise">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-zinc-50">BGM 配乐</h3>
          <p className="text-xs text-ink-300 mt-0.5">
            点击下拉选曲 · 内嵌试听 · 「随机」换一首
          </p>
        </div>
        <button
          type="button"
          onClick={pickRandom}
          disabled={list.length === 0}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition shrink-0",
            "gradient-iris text-white hover:brightness-110 active:scale-[0.98] ring-glow",
            list.length === 0 && "opacity-50 cursor-not-allowed"
          )}
        >
          <Shuffle className="size-3.5" />
          随机
        </button>
      </div>

      {/* 下拉触发器 */}
      <div className="relative" ref={wrapRef}>
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setOpen((o) => !o)}
          disabled={loading}
          className={cn(
            "w-full flex items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition",
            "border-white/10 bg-white/[0.04] text-zinc-50",
            "hover:border-iris-400/40 hover:bg-white/[0.06]",
            open && "border-iris-400/60 bg-white/[0.07]",
            loading && "opacity-60"
          )}
        >
          {loading ? (
            <Loader2 className="size-4 animate-spin text-ink-300" />
          ) : selected ? (
            <Music2 className="size-4 text-iris-300" />
          ) : (
            <Music2 className="size-4 text-ink-300" />
          )}
          <span className="flex-1 truncate text-left">
            {loading
              ? "加载曲库…"
              : selected
                ? selectedName
                : list.length === 0
                  ? "曲库为空"
                  : "选择一首 BGM"}
          </span>
          <ChevronDown
            className={cn(
              "size-4 text-ink-300 transition-transform",
              open && "rotate-180 text-iris-300"
            )}
          />
        </button>

        {/* 清除选择按钮 —— 提到外层避免 button 嵌套 */}
        {selected && !loading && (
          <button
            type="button"
            aria-label="清除选择"
            onClick={(e) => {
              e.stopPropagation();
              onChange(null);
            }}
            className={cn(
              "absolute right-9 top-1/2 -translate-y-1/2 z-10",
              "size-5 grid place-items-center rounded-md",
              "text-ink-300 hover:text-ink-100 hover:bg-white/10"
            )}
            title="清除选择"
          >
            <X className="size-3" />
          </button>
        )}

        {/* 弹出下拉 —— Portal 到 body，逃出 .glass 创建的 stacking context */}
        {open && !loading && list.length > 0 && mounted && dropdownPos &&
          createPortal(
            <div
              id="bgm-dropdown-portal"
              style={{
                position: "fixed",
                top: dropdownPos.top,
                left: dropdownPos.left,
                width: dropdownPos.width,
                zIndex: 9999,
              }}
              className={cn(
                "rounded-xl border border-white/15 bg-zinc-900",
                "shadow-[0_24px_60px_-12px_rgba(0,0,0,0.6),0_0_0_1px_rgba(139,92,246,0.15)]",
                "p-1.5 space-y-1",
                "max-h-72 overflow-y-auto"
              )}
            >
              {list.map((b) => {
                const active = selected === b.url;
                const isPlaying = playing === b.url;
                return (
                  <div
                    key={b.url}
                    className={cn(
                      "flex items-center gap-2 rounded-lg px-2 py-1.5 transition",
                      active
                        ? "bg-iris-500/15 ring-1 ring-iris-400/30"
                        : "hover:bg-white/[0.06]"
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => togglePlay(b)}
                      className={cn(
                        "size-7 grid place-items-center rounded-md transition shrink-0",
                        isPlaying
                          ? "bg-iris-500 text-white"
                          : "bg-white/5 text-ink-200 hover:bg-white/10"
                      )}
                      aria-label={isPlaying ? "暂停" : "试听"}
                      title={isPlaying ? "暂停" : "试听"}
                    >
                      {isPlaying ? (
                        <Pause className="size-3.5" />
                      ) : (
                        <Play className="size-3.5" />
                      )}
                    </button>
                    <div className="flex-1 min-w-0">
                      <div
                        className={cn(
                          "text-xs truncate cursor-pointer",
                          active ? "text-zinc-50" : "text-ink-100"
                        )}
                        onClick={() => onChange(active ? null : b.url)}
                        title={b.name}
                      >
                        {b.name}
                      </div>
                      {isPlaying && duration > 0 && (
                        <div className="mt-1 h-0.5 w-full rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full gradient-cyan transition-all"
                            style={{
                              width: `${Math.min(
                                100,
                                (currentTime / duration) * 100
                              )}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onChange(active ? null : b.url)}
                      className={cn(
                        "size-7 grid place-items-center rounded-md transition shrink-0",
                        active
                          ? "bg-iris-500/20 text-iris-200"
                          : "bg-white/5 text-ink-300 hover:bg-white/10"
                      )}
                      aria-label={active ? "取消选择" : "选中"}
                      title={active ? "取消选择" : "选中这首"}
                    >
                      {active ? (
                        <Check className="size-3.5" />
                      ) : (
                        <Volume2 className="size-3.5" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>,
            document.body
          )}

        {open && !loading && list.length === 0 && mounted && dropdownPos &&
          createPortal(
            <div
              id="bgm-dropdown-portal"
              style={{
                position: "fixed",
                top: dropdownPos.top,
                left: dropdownPos.left,
                width: dropdownPos.width,
                zIndex: 9999,
              }}
              className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200"
            >
              public/bgm 目录里没有可用音乐
            </div>,
            document.body
          )}
      </div>
    </div>
  );
}
