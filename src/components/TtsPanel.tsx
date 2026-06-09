"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { Loader2, Mic, Upload, Download } from "lucide-react";
import { cn, formatBytes, formatDuration } from "@/lib/utils";

type Props = {
  text: string;
  audioBase64?: string;
  audioMime?: string;
  loading: boolean;
  warning?: string;
  onClone: (audioBase64: string) => Promise<void> | void;
};

const MIN_DURATION = 10;
const MAX_DURATION = 60;
const MAX_SIZE = 20 * 1024 * 1024; // 20MB

export function TtsPanel({
  text,
  audioBase64,
  audioMime = "audio/wav",
  loading,
  warning,
  onClone,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    setError(null);
    if (!f) return;
    if (!/^audio\//.test(f.type)) {
      setError("请上传音频文件（mp3 / wav / m4a）");
      return;
    }
    if (f.size > MAX_SIZE) {
      setError("音频文件不能超过 20MB");
      return;
    }
    setFile(f);
    const url = URL.createObjectURL(f);
    setPreviewUrl(url);
    setDuration(0);
  }

  function clearFile() {
    setFile(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setDuration(0);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function handleClone() {
    if (!file) {
      setError("请先上传个人声音样本（10s ~ 60s）");
      return;
    }
    if (duration > 0 && duration < MIN_DURATION) {
      setError(`参考音频时长需 ≥ ${MIN_DURATION}s，请重新录制`);
      return;
    }
    if (duration > MAX_DURATION) {
      setError(`参考音频时长需 ≤ ${MAX_DURATION}s，请截取片段`);
      return;
    }
    setError(null);
    const buf = await file.arrayBuffer();
    const b64 = btoa(
      new Uint8Array(buf).reduce((s, b) => s + String.fromCharCode(b), "")
    );
    await onClone(b64);
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <h3 className="text-base font-semibold text-zinc-50">声音克隆配音</h3>

      {/* 上传区 */}
      <div>
        <input
          ref={fileRef}
          type="file"
          accept="audio/*"
          className="hidden"
          onChange={onFileChange}
        />
        {!file ? (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="w-full rounded-xl border border-dashed border-white/15 bg-white/[0.02] hover:bg-white/[0.04] hover:border-iris-400/40 transition p-5 flex flex-col items-center gap-2 text-ink-200"
          >
            <div className="size-10 rounded-xl bg-iris-500/15 text-iris-300 grid place-items-center">
              <Upload className="size-5" />
            </div>
            <div className="text-sm">点击上传个人声音样本</div>
            <div className="text-[11px] text-ink-400">
              支持 mp3 / wav / m4a · 时长 {MIN_DURATION}s ~ {MAX_DURATION}s · ≤ 20MB
            </div>
          </button>
        ) : (
          <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-lg bg-iris-500/20 text-iris-300 grid place-items-center shrink-0">
                <Mic className="size-4" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm text-zinc-50 truncate">{file.name}</div>
                <div className="text-[11px] text-ink-300 tabular-nums">
                  {formatBytes(file.size)} ·{" "}
                  {duration > 0 ? formatDuration(duration) : "读取中…"}
                </div>
              </div>
              <button
                type="button"
                onClick={clearFile}
                className="text-[11px] text-ink-300 hover:text-ink-100"
              >
                重选
              </button>
            </div>
            <audio
              src={previewUrl ?? undefined}
              onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
              controls
              className="w-full h-9"
            />
          </div>
        )}
        {error && <p className="mt-2 text-xs text-rose-400/90">{error}</p>}
      </div>

      <button
        type="button"
        onClick={handleClone}
        disabled={loading || !text.trim() || !file}
        className={cn(
          "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition",
          loading || !text.trim() || !file
            ? "bg-white/5 text-ink-400 cursor-not-allowed"
            : "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow"
        )}
      >
        {loading ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            克隆中…
          </>
        ) : (
          <>
            <Mic className="size-4" />
            生成我的配音
          </>
        )}
      </button>

      {/* 结果 */}
      {(audioBase64 || warning) && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs uppercase tracking-wider text-ink-300">
              生成配音
            </span>
            {audioBase64 && (
              <DownloadButton
                audioBase64={audioBase64}
                audioMime={audioMime}
              />
            )}
          </div>
          {audioBase64 ? (
            <audio
              ref={audioRef}
              src={`data:${audioMime};base64,${audioBase64}`}
              controls
              className="w-full h-10"
            />
          ) : (
            <div className="text-xs text-ink-400">暂无音频</div>
          )}
          {warning && (
            <p className="text-[11px] text-amber-400/90">{warning}</p>
          )}
          <p className="text-[10px] text-ink-400 leading-relaxed">
            提示：声音克隆需要连接可用的配音服务。未配置时会尝试使用通用配音。
          </p>
        </div>
      )}
    </div>
  );
}

function DownloadButton({
  audioBase64,
  audioMime,
}: {
  audioBase64: string;
  audioMime: string;
}) {
  // 在事件回调内调用 Date.now()，符合 React 纯函数规则
  function onClick() {
    const link = document.createElement("a");
    link.href = `data:${audioMime};base64,${audioBase64}`;
    link.download = `ai-voice-${Date.now()}.${audioMime.split("/")[1] || "wav"}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 text-[11px] text-ink-200 hover:text-ink-50"
    >
      <Download className="size-3" />
      下载
    </button>
  );
}
