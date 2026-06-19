"use client";

import { useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Loader2,
  Mic,
  Download,
  X,
} from "lucide-react";
import { cn, formatDuration } from "@/lib/utils";

export type VideoMeta = {
  videoUrl: string;
  cover?: string;
  title?: string;
  author?: string;
  duration?: number;
};

type Props = {
  meta?: VideoMeta;
  onReady?: () => void;
  onTranscript?: (text: string) => void;
  onTranscribeProgress?: (info: { progress?: number; status?: string }) => void;
  loading?: boolean;
  autoTranscribe?: boolean;
};

/**
 * 视频预览 + 转写一体化面板
 */
export function VideoPreview({
  meta,
  onReady,
  onTranscript,
  onTranscribeProgress,
  loading,
  autoTranscribe = false,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const autoStartedRef = useRef(false);
  const readyNotifiedRef = useRef(false);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(meta?.duration ?? 0);
  const [transcribing, setTranscribing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [transcript, setTranscript] = useState("");
  const [downloadInfo, setDownloadInfo] = useState<{
    progress?: number;
    status?: string;
  } | null>(null);

  // 当 meta 变化时通过 key 重置整个组件（避免在 effect 内 setState）
  // 此处不再使用 useEffect 同步状态；切换视频时由父组件通过不同的 meta.videoUrl 触发重挂载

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

  async function handleTranscribe() {
    if (!meta) return;
    if (transcribing) return;
    setTranscribing(true);
    setTranscript("");
    setDownloadInfo({ status: "initiate" });

    try {
      const { getTranscriber } = await import("@/lib/whisper");
      const transcriber = await getTranscriber("small", (info) => {
        setDownloadInfo({
          status: info.status,
          progress:
            typeof info.progress === "number"
              ? info.progress
              : info.loaded && info.total
                ? Math.round((info.loaded / info.total) * 100)
                : undefined,
        });
        onTranscribeProgress?.(info);
      });
      setDownloadInfo({ status: "ready", progress: 100 });
      const videoRes = await fetch(meta.videoUrl, { cache: "no-store" });
      if (!videoRes.ok) throw new Error(`读取视频失败 ${videoRes.status}`);
      const text = await transcriber(await videoRes.blob(), "zh");
      setTranscript(text);
      onTranscript?.(text);
    } catch (e) {
      // whisper.ts 在取消时抛带 name="TranscribeCancelledError" 的 Error
      if (
        e instanceof Error &&
        (e.name === "TranscribeCancelledError" ||
          e.message === "转写已取消")
      ) {
        // 用户主动取消：保留已转写部分（若有），不当作错误
        setDownloadInfo(null);
        return;
      }
      const message = `转写失败：${e instanceof Error ? e.message : "未知错误"}`;
      setTranscript(message);
      onTranscript?.(message);
    } finally {
      setTranscribing(false);
      setDownloadInfo(null);
    }
  }

  async function handleCancel() {
    if (!transcribing) return;
    const { cancelTranscribe } = await import("@/lib/whisper");
    cancelTranscribe();
    // 视觉上立即给个反馈：状态文本切换
    setDownloadInfo((d) => (d ? { ...d, status: "cancelling" } : d));
  }

  if (!meta) {
    return (
      <div className="glass rounded-2xl aspect-video w-full flex flex-col items-center justify-center gap-3 text-ink-300">
        <div className="size-12 rounded-2xl bg-white/5 grid place-items-center">
          <Play className="size-5" />
        </div>
        <p className="text-sm">粘贴抖音链接后，视频将出现在这里</p>
        <p className="text-xs text-ink-400">
          解析成功后会自动提取口播内容
        </p>
      </div>
    );
  }

  return (
    <div className="glass rounded-2xl overflow-hidden animate-rise">
      {loadError && (
        <div className="text-xs rounded-t-2xl border-b border-rose-400/30 bg-rose-500/10 text-rose-200 px-4 py-2">
          视频加载失败：{loadError}。通常是 CORS 或视频编码不被浏览器支持。
        </div>
      )}
      <div className="relative aspect-video bg-black">
        <video
          ref={videoRef}
          src={meta.videoUrl}
          poster={meta.cover}
          playsInline
          crossOrigin="anonymous"
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            if (!duration) setDuration(v.duration);
            setLoadError(null);
            if (!readyNotifiedRef.current) {
              readyNotifiedRef.current = true;
              onReady?.();
            }
            if (autoTranscribe && !autoStartedRef.current) {
              autoStartedRef.current = true;
              window.setTimeout(() => {
                void handleTranscribe();
              }, 250);
            }
          }}
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration) setProgress(v.currentTime / v.duration);
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onError={(e) => {
            const v = e.currentTarget;
            // 浏览器因 CORS/格式不可用时会报 NotSupportedError
            const code = v.error?.code;
            const msg = v.error?.message || "视频加载失败";
            setLoadError(`[code ${code ?? "?"}] ${msg}`);
            setPlaying(false);
          }}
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

      {/* 进度条 */}
      <div className="px-4 pt-3">
        <div className="h-1 w-full rounded-full bg-white/5 overflow-hidden">
          <div
            className="h-full gradient-iris transition-[width] duration-200"
            style={{ width: `${Math.min(100, progress * 100)}%` }}
          />
        </div>
      </div>

      {/* 控制条 */}
      <div className="flex items-center gap-2 p-3">
        <button
          type="button"
          onClick={togglePlay}
          className="size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-100"
          aria-label={playing ? "暂停" : "播放"}
        >
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <button
          type="button"
          onClick={toggleMute}
          className="size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-100"
          aria-label={muted ? "取消静音" : "静音"}
        >
          {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
        </button>
        <span className="text-xs text-ink-300 tabular-nums">
          {formatDuration(progress * duration)} / {formatDuration(duration)}
        </span>

        <div className="ml-auto flex items-center gap-2">
          <a
            href={meta.videoUrl}
            target="_blank"
            rel="noopener noreferrer"
            download
            className="size-9 grid place-items-center rounded-lg hover:bg-white/5 text-ink-200"
            aria-label="下载原视频"
            title="下载原视频"
          >
            <Download className="size-4" />
          </a>
          <button
            type="button"
            onClick={transcribing ? handleCancel : handleTranscribe}
            disabled={!transcribing && loading}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
              transcribing
                ? "bg-rose-500/15 text-rose-200 ring-1 ring-rose-400/30 hover:bg-rose-500/25"
                : "gradient-iris text-white hover:brightness-110 ring-glow"
            )}
          >
            {transcribing ? (
              <>
                <X className="size-3.5" />
                取消转写
              </>
            ) : (
              <>
                <Mic className="size-3.5" />
                转写文案
              </>
            )}
          </button>
        </div>
      </div>

      {/* 下载 / 转写状态 */}
      {(downloadInfo || transcribing) && (
        <div className="px-4 pb-3">
          <div className="rounded-lg border border-white/8 bg-white/[0.02] p-3 text-xs space-y-2">
            <div className="flex items-center justify-between text-ink-200">
              <span>
                {downloadInfo?.status === "cancelling"
                  ? "正在取消…"
                  : downloadInfo?.status === "ready"
                    ? "准备完成，正在提取口播内容…"
                    : downloadInfo?.status === "initiate"
                      ? "正在准备本地转写能力…"
                      : downloadInfo?.status === "download" ||
                          downloadInfo?.status === "progress"
                        ? "正在下载本地转写资源…"
                        : downloadInfo?.status === "decode"
                          ? "正在解码视频音频…"
                          : downloadInfo?.status === "transcribe"
                            ? `正在提取口播内容…`
                            : "处理中…"}
              </span>
              <span className="tabular-nums text-ink-300">
                {typeof downloadInfo?.progress === "number"
                  ? `${downloadInfo.progress.toFixed(0)}%`
                  : transcribing
                    ? "转写中"
                    : ""}
              </span>
            </div>
            {typeof downloadInfo?.progress === "number" && (
              <div className="h-1 w-full rounded-full bg-white/5 overflow-hidden">
                <div
                  className="h-full gradient-cyan"
                  style={{ width: `${downloadInfo.progress}%` }}
                />
              </div>
            )}
            <p className="text-ink-400">正在本地处理视频音频，请保持页面打开。</p>
          </div>
        </div>
      )}

      {/* 元信息 —— 标题与作者左右分布 */}
      {(meta.title || meta.author) && (
        <div className="px-4 pb-4 -mt-1 flex items-center justify-between gap-3 min-w-0">
          <p className="text-sm font-medium text-zinc-100 line-clamp-1 min-w-0 flex-1">
            {meta.title || "无标题"}
          </p>
          {meta.author && (
            <span className="text-xs text-ink-300 shrink-0">@{meta.author}</span>
          )}
        </div>
      )}

      {/* 提示：转写结果在「改写」面板的「原文」区查看 */}
      {transcript && (
        <div className="px-4 pb-4 -mt-1">
          <p className="text-[11px] text-ink-400">
            转写结果已发送到「改写」面板的「原文」区 →
          </p>
        </div>
      )}
    </div>
  );
}
