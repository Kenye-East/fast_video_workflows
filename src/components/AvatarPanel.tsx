"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import {
  Loader2,
  Video as VideoIcon,
  Download,
  User2,
  Sparkles,
  AlertCircle,
  Subtitles,
} from "lucide-react";
import { cn, formatBytes } from "@/lib/utils";

type Props = {
  text: string; // 改写后的口播文案
  videoUrl?: string;
  loading: boolean;
  taskId?: string;
  status?: "pending" | "processing" | "done" | "failed";
  error?: string;
  warning?: string;
  onSynthesize: (input: {
    videoFile: File;
    burnSubtitle: boolean;
  }) => Promise<void> | void;
  onPoll?: (taskId: string) => Promise<void> | void;
};

const MAX_VIDEO_SIZE = 200 * 1024 * 1024; // 200MB

export function AvatarPanel({
  text,
  videoUrl,
  loading,
  taskId,
  status,
  error,
  warning,
  onSynthesize,
  onPoll,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoPreview, setVideoPreview] = useState<string | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [size, setSize] = useState(0);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [burnSubtitle, setBurnSubtitle] = useState(true);

  function readFile(f: File) {
    setLocalError(null);
    if (!/^video\//.test(f.type) && !/\.(mp4|mov|webm|m4v)$/i.test(f.name)) {
      setLocalError("请上传视频文件（mp4 / mov / webm）");
      return;
    }
    if (f.size > MAX_VIDEO_SIZE) {
      setLocalError("视频不能超过 200MB");
      return;
    }
    setVideoFile(f);
    setFilename(f.name);
    setSize(f.size);
    const url = URL.createObjectURL(f);
    setVideoPreview(url);
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (f) readFile(f);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files?.[0];
    if (f) readFile(f);
  }

  function clearVideo() {
    setVideoFile(null);
    if (videoPreview) URL.revokeObjectURL(videoPreview);
    setVideoPreview(null);
    setFilename(null);
    setSize(0);
    setLocalError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function handleSubmit() {
    if (!videoFile) {
      setLocalError("请上传一段 10-20 秒的真人出镜视频");
      return;
    }
    if (!text.trim()) {
      setLocalError("改写文案不能为空");
      return;
    }
    setLocalError(null);
    await onSynthesize({ videoFile, burnSubtitle });
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <h3 className="text-base font-semibold text-zinc-50">数字人成片</h3>

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={onFileChange}
      />
      {!videoPreview ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          onClick={() => fileRef.current?.click()}
          className={cn(
            "rounded-xl border border-dashed p-6 flex flex-col items-center gap-2 cursor-pointer transition",
            dragging
              ? "border-iris-400/60 bg-iris-500/10"
              : "border-white/15 bg-white/[0.02] hover:border-iris-400/40 hover:bg-white/[0.04]"
          )}
        >
          <div className="size-12 rounded-2xl bg-iris-500/15 text-iris-300 grid place-items-center">
            <VideoIcon className="size-5" />
          </div>
          <div className="text-sm text-zinc-100">点击或拖拽上传真人视频</div>
          <div className="text-[11px] text-ink-400 text-center">
            mp4 / mov / webm · 10-20s · 正面、清晰、光线均匀 · ≤ 200MB
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
          <div className="flex items-center gap-3">
            <User2 className="size-4 text-ink-300 shrink-0" />
            <div className="flex-1 min-w-0">
              <div className="text-sm text-zinc-50 truncate">{filename}</div>
              <div className="text-[11px] text-ink-300 tabular-nums mt-0.5">
                {formatBytes(size)}
              </div>
            </div>
            <button
              type="button"
              onClick={clearVideo}
              className="text-[11px] text-ink-300 hover:text-ink-100"
            >
              移除
            </button>
          </div>
          <video
            src={videoPreview}
            controls
            playsInline
            className="w-full max-h-48 rounded-lg bg-black"
          />
        </div>
      )}

      {/* 字幕开关 */}
      <label
        className={cn(
          "flex items-center gap-2 rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2 cursor-pointer select-none",
          burnSubtitle && "border-iris-400/40 bg-iris-500/5"
        )}
      >
        <input
          type="checkbox"
          checked={burnSubtitle}
          onChange={(e) => setBurnSubtitle(e.target.checked)}
          className="accent-iris-500"
        />
        <Subtitles className="size-3.5 text-ink-300" />
        <span className="text-xs text-zinc-100">自动烧录字幕（白字 + 黑色描边，底部居中）</span>
      </label>

      {(loading || status) && (
        <div className="rounded-lg border border-white/8 bg-white/[0.02] p-3 text-xs space-y-2">
          <div className="flex items-center justify-between text-ink-200">
            <span className="inline-flex items-center gap-1.5">
              {status === "failed" ? (
                <AlertCircle className="size-3.5 text-rose-400" />
              ) : (
                <Loader2 className="size-3.5 animate-spin text-iris-300" />
              )}
              {status === "pending"
                ? "任务已提交，等待调度…"
                : status === "processing"
                  ? "正在合成中（数字人 + 配音）…"
                  : status === "done"
                    ? "合成完成"
                    : status === "failed"
                      ? `合成失败${error ? `：${error}` : ""}`
                      : "处理中…"}
            </span>
            {taskId && (
              <button
                type="button"
                onClick={() => onPoll?.(taskId)}
                className="text-ink-300 hover:text-ink-100"
              >
                手动刷新
              </button>
            )}
          </div>
          {status !== "failed" && status !== "done" && (
            <div className="h-1 w-full rounded-full bg-white/5 overflow-hidden">
              <div
                className={cn(
                  "h-full transition-all",
                  status === "processing"
                    ? "gradient-cyan animate-shimmer"
                    : "gradient-iris"
                )}
                style={{
                  width:
                    status === "pending"
                      ? "15%"
                      : status === "processing"
                        ? "60%"
                        : "0%",
                }}
              />
            </div>
          )}
        </div>
      )}

      {(localError || warning) && (
        <p
          className={cn(
            "text-xs",
            localError ? "text-rose-400/90" : "text-amber-400/90"
          )}
        >
          {localError || warning}
        </p>
      )}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={loading || !videoFile}
        className={cn(
          "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition",
          loading || !videoFile
            ? "bg-white/5 text-ink-400 cursor-not-allowed"
            : "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow"
        )}
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            合成中…
          </>
        ) : (
          <>
            <Sparkles className="size-4" />
            一键合成口播成片
          </>
        )}
      </button>

      {error && !loading && (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/5 p-3 text-xs text-rose-200/90">
          {error}
        </div>
      )}

      {videoUrl && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-ink-300">
              数字人成片
            </span>
            <a
              href={videoUrl}
              target="_blank"
              rel="noopener noreferrer"
              download="avatar-video.mp4"
              className="inline-flex items-center gap-1 text-[11px] text-ink-200 hover:text-ink-50"
            >
              <Download className="size-3" />
              下载 MP4
            </a>
          </div>
          <video
            src={videoUrl}
            controls
            playsInline
            className="w-full aspect-video rounded-lg bg-black"
          />
        </div>
      )}
    </div>
  );
}
