"use client";

import { useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Upload, Video as VideoIcon, X as XIcon } from "lucide-react";
import { cn, formatBytes } from "@/lib/utils";

export type MaterialMode = "single" | "separate";

type Props = {
  mode: MaterialMode;
  videoFile: File | null;
  previewUrl: string | null;
  onModeChange: (mode: MaterialMode) => void;
  onChange: (file: File | null, previewUrl: string | null) => void;
};

const MAX_VIDEO_SIZE = 200 * 1024 * 1024;

export function AvatarSourcePanel({
  mode,
  videoFile,
  previewUrl,
  onModeChange,
  onChange,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function readFile(file: File) {
    setError(null);
    if (!/^video\//.test(file.type) && !/\.(mp4|mov|webm|m4v)$/i.test(file.name)) {
      setError("请上传视频文件：mp4 / mov / webm");
      return;
    }
    if (file.size > MAX_VIDEO_SIZE) {
      setError("视频不能超过 200MB");
      return;
    }
    onChange(file, URL.createObjectURL(file));
  }

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) readFile(file);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) readFile(file);
  }

  function clearVideo() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    onChange(null, null);
    setError(null);
    if (fileRef.current) fileRef.current.value = "";
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <div>
        <h3 className="text-base font-semibold text-zinc-50">素材输入</h3>
        <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-black/25 p-1 border border-white/8">
          <ModeButton
            active={mode === "single"}
            label="单文件"
            onClick={() => onModeChange("single")}
          />
          <ModeButton
            active={mode === "separate"}
            label="分离上传"
            onClick={() => onModeChange("separate")}
          />
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={onFileChange}
      />

      {!videoFile ? (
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
            <Upload className="size-5" />
          </div>
          <div className="text-sm text-zinc-100">
            {mode === "single" ? "上传带声音视频" : "上传出镜视频"}
          </div>
          <div className="text-[11px] text-ink-400 text-center leading-relaxed">
            {mode === "single"
              ? "系统会自动从视频里提取口播音频，也可以后续替换。"
              : "视频可以无声，口播音频在下方单独上传或生成。"}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-white/10 bg-black/40 overflow-hidden">
          <video
            src={previewUrl ?? undefined}
            controls
            playsInline
            className="w-full max-h-[420px] bg-black"
          />
          <div className="flex items-center gap-3 px-3 py-2 border-t border-white/10 bg-white/[0.02]">
            <div className="size-7 rounded-md bg-iris-500/15 text-iris-300 grid place-items-center shrink-0">
              <VideoIcon className="size-3.5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs text-zinc-100 truncate">{videoFile.name}</div>
              <div className="text-[10px] text-ink-300 tabular-nums">
                {formatBytes(videoFile.size)}
              </div>
            </div>
            <button
              type="button"
              onClick={clearVideo}
              className="inline-flex items-center gap-1 text-[11px] text-ink-300 hover:text-ink-100"
            >
              <XIcon className="size-3" />
              移除
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-rose-400/90">{error}</p>}
    </div>
  );
}

function ModeButton({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-lg px-3 py-2 text-xs font-medium transition",
        active
          ? "bg-iris-500/20 text-zinc-50 border border-iris-400/40"
          : "text-ink-300 hover:text-zinc-100 hover:bg-white/[0.04]"
      )}
    >
      {label}
    </button>
  );
}
