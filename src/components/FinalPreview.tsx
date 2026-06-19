"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Download,
  Film,
  Maximize2,
  Minimize2,
  FlaskConical,
} from "lucide-react";
import { formatDuration } from "@/lib/utils";

export type VideoMeta = {
  videoUrl: string;
  cover?: string;
  title?: string;
  author?: string;
  duration?: number;
};

type Props = {
  meta?: VideoMeta;
  loading?: boolean;
  /** 测试环境快捷键：用预设视频直接当作成片 */
  onUseTestVideo?: () => void;
  /** 预设测试视频的展示标签（仅在显示测试按钮时使用） */
  testVideoLabel?: string;
};

/**
 * 成片预览（发布前的最终视频）
 * - 与左列的 VideoPreview 拆开：成片只负责最终视频
 * - 空态文案也对位：成片未生成时显示「合成后将在这里预览」
 * - 播放控制 + 进度 + 下载，与当前玻璃风格一致
 */
export function FinalPreview({ meta, loading, onUseTestVideo, testVideoLabel }: Props) {
  const playerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(meta?.duration ?? 0);

  useEffect(() => {
    function handleFullscreenChange() {
      setFullscreen(document.fullscreenElement === playerRef.current);
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, []);

  function togglePlay() {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play();
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  }

  function toggleMute() {
    const v = videoRef.current;
    if (!v) return;
    v.muted = !v.muted;
    setMuted(v.muted);
  }

  async function toggleFullscreen() {
    const player = playerRef.current;
    if (!player) return;
    if (document.fullscreenElement === player) {
      await document.exitFullscreen();
      return;
    }
    await player.requestFullscreen();
  }

  if (!meta) {
    return (
      <div className="glass rounded-2xl p-4 md:p-5 space-y-3 animate-rise">
        <h3 className="text-base font-semibold text-zinc-50">成片预览</h3>
        <div className="aspect-video w-full flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/10 text-ink-300">
          <div className="size-12 rounded-2xl bg-white/5 grid place-items-center">
            {loading ? (
              <span className="size-5 rounded-full border-2 border-iris-300/40 border-t-iris-300 animate-spin" />
            ) : (
              <Film className="size-5" />
            )}
          </div>
          <p className="text-sm">
            {loading ? "正在合成数字人成片…" : "尚未生成成片"}
          </p>
          <p className="text-xs text-ink-400">
            在中间列填好转写 / 改写 / 数字人 → 这里会即时显示
          </p>
          {onUseTestVideo ? (
            <button
              type="button"
              onClick={onUseTestVideo}
              className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-400/5 px-3 py-1.5 text-xs text-amber-200 hover:border-amber-400/60 hover:bg-amber-400/10"
              title={testVideoLabel ?? "测试环境快捷键"}
            >
              <FlaskConical className="size-3.5" />
              使用测试成片
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-3 animate-rise">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-base font-semibold text-zinc-50">成片预览</h3>
          <p className="text-xs text-ink-300 mt-0.5">
            {meta.title ?? "成片已就绪，可进入发布"}
          </p>
        </div>
        <a
          href={meta.videoUrl}
          target="_blank"
          rel="noopener noreferrer"
          download
          className="inline-flex items-center gap-1.5 rounded-lg bg-white/5 border border-white/10 px-2.5 py-1.5 text-xs text-ink-100 hover:border-iris-400/40 hover:text-zinc-50"
        >
          <Download className="size-3.5" />
          下载
        </a>
      </div>

      <div
        ref={playerRef}
        className="rounded-xl overflow-hidden border border-white/8 bg-zinc-950 fullscreen:flex fullscreen:flex-col fullscreen:justify-center"
      >
        <div
          className="relative aspect-video bg-black fullscreen:flex-1 fullscreen:aspect-auto"
          onDoubleClick={() => void toggleFullscreen()}
        >
          <video
            ref={videoRef}
            src={meta.videoUrl}
            poster={meta.cover}
            playsInline
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              if (!duration) setDuration(v.duration);
            }}
            onTimeUpdate={(e) => {
              const v = e.currentTarget;
              if (v.duration) setProgress(v.currentTime / v.duration);
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            className="absolute inset-0 size-full object-contain"
          />
          {!playing && (
            <button
              type="button"
              onClick={togglePlay}
              className="absolute inset-0 grid place-items-center group"
              aria-label="播放"
            >
              <span className="size-16 rounded-full bg-white/10 backdrop-blur-md border border-white/15 grid place-items-center transition group-hover:scale-105 group-hover:bg-white/15">
                <Play className="size-7 text-white fill-white" />
              </span>
            </button>
          )}
        </div>
        <div className="px-4 pt-3">
          <div className="h-1 w-full rounded-full bg-white/5 overflow-hidden">
            <div
              className="h-full gradient-iris transition-[width] duration-200"
              style={{ width: `${Math.min(100, progress * 100)}%` }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2 p-3">
          <button
            type="button"
            onClick={togglePlay}
            className="size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-100"
            aria-label={playing ? "暂停" : "播放"}
          >
            {playing ? (
              <Pause className="size-4" />
            ) : (
              <Play className="size-4" />
            )}
          </button>
          <button
            type="button"
            onClick={toggleMute}
            className="size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-100"
            aria-label={muted ? "取消静音" : "静音"}
          >
            {muted ? (
              <VolumeX className="size-4" />
            ) : (
              <Volume2 className="size-4" />
            )}
          </button>
          <span className="text-xs text-ink-300 tabular-nums">
            {formatDuration(progress * duration)} / {formatDuration(duration)}
          </span>
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="ml-auto size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-100"
            aria-label={fullscreen ? "退出全屏" : "全屏播放"}
            title={fullscreen ? "退出全屏" : "全屏播放"}
          >
            {fullscreen ? (
              <Minimize2 className="size-4" />
            ) : (
              <Maximize2 className="size-4" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
