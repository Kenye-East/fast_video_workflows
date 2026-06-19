"use client";

import {
  CheckCircle2,
  Download,
  Loader2,
  Mic,
  RefreshCw,
  Upload,
  Volume2,
} from "lucide-react";
import { useRef, useState, type ChangeEvent } from "react";
import { cn, formatBytes, formatDuration } from "@/lib/utils";

export type AudioSource = "extracted" | "uploaded" | "generated";
export type VoicePresetId = "female" | "male";

export type VoicePreset = {
  id: VoicePresetId;
  label: string;
  description: string;
  url: string;
  referenceText: string;
};

export const VOICE_PRESETS: VoicePreset[] = [
  {
    id: "female",
    label: "\u5973\u58f0",
    description: "\u81ea\u7136\u53e3\u64ad\u5973\u58f0",
    url: "/voices/female.mp3",
    referenceText:
      "\u4f60\u6709\u6ca1\u6709\u53d1\u73b0\uff0c\u6700\u8fd1\u5f88\u591a\u8d26\u53f7\u90fd\u5f00\u59cb\u7528\u6570\u5b57\u4eba\u51fa\u955c\u4e86\uff1f\u4ee5\u524d\u505a\u4e00\u671f\u53e3\u64ad\u89c6\u9891\uff0c\u53ef\u80fd\u8981\u5199\u7a3f\u3001\u62cd\u6444\u3001\u8865\u5149\u3001\u526a\u8f91\uff0c\u6298\u817e\u534a\u5929\u8fd8\u4e0d\u4e00\u5b9a\u6ee1\u610f\u3002\u73b0\u5728\u7684\u601d\u8def\u5c31\u4e0d\u4e00\u6837\u4e86\uff0c\u4f60\u53ea\u8981\u51c6\u5907\u4e00\u6bb5\u4eba\u7269\u89c6\u9891\uff0c\u518d\u914d\u4e0a\u4e00\u6bb5\u6e05\u695a\u7684\u58f0\u97f3\u3002",
  },
  {
    id: "male",
    label: "\u7537\u58f0",
    description: "\u81ea\u7136\u53e3\u64ad\u7537\u58f0",
    url: "/voices/male.mp3",
    referenceText:
      "\u5927\u5bb6\u597d\uff0c\u6b22\u8fce\u6536\u770b\u672c\u671f\u5185\u5bb9\u3002\u4eca\u5929\u6211\u4eec\u6765\u804a\u4e00\u4e2a\u975e\u5e38\u5b9e\u7528\u7684\u4eba\u5de5\u667a\u80fd\u5de5\u5177\uff0c\u5b83\u53ef\u4ee5\u6839\u636e\u4e00\u6bb5\u89c6\u9891\u548c\u4e00\u6bb5\u97f3\u9891\uff0c\u81ea\u52a8\u751f\u6210\u4e00\u4e2a\u4f1a\u5f00\u53e3\u8bf4\u8bdd\u7684\u6570\u5b57\u4eba\u3002\u8fd9\u4e2a\u8fc7\u7a0b\u770b\u8d77\u6765\u5f88\u590d\u6742\uff0c\u4f46\u6838\u5fc3\u903b\u8f91\u5176\u5b9e\u5f88\u7b80\u5355\uff1a\u5148\u51c6\u5907\u4e00\u4e2a\u6e05\u6670\u7684\u4eba\u50cf\u89c6\u9891\uff0c\u518d\u51c6\u5907\u4e00\u6bb5\u5e72\u51c0\u7684\u53e3\u64ad\u97f3\u9891\uff0c\u7cfb\u7edf\u5c31\u4f1a\u6839\u636e\u97f3\u9891\u5185\u5bb9\u9a71\u52a8\u4eba\u7269\u5634\u578b\uff0c\u751f\u6210\u6700\u7ec8\u7684\u53e3\u64ad\u6210\u7247\u3002",
  },
];
type Props = {
  text: string;
  videoReady: boolean;
  source: AudioSource;
  selectedVoice: VoicePresetId;
  audioUrl?: string;
  duration?: number;
  loading: boolean;
  extracting: boolean;
  transcribing: boolean;
  referenceReady: boolean;
  error?: string;
  warning?: string;
  onSourceChange: (source: AudioSource) => void;
  onVoiceChange: (voice: VoicePresetId) => void;
  onUploadAudio: (file: File, previewUrl: string, duration?: number) => void;
  onClearAudio: () => void;
  onExtract: () => Promise<void> | void;
  onGenerate: () => Promise<void> | void;
};

const MAX_AUDIO_SIZE = 20 * 1024 * 1024;

export function AvatarAudioPanel({
  text,
  videoReady,
  source,
  selectedVoice,
  audioUrl,
  duration,
  loading,
  extracting,
  transcribing,
  referenceReady,
  error,
  warning,
  onSourceChange,
  onVoiceChange,
  onUploadAudio,
  onClearAudio,
  onExtract,
  onGenerate,
}: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const ready = Boolean(audioUrl) && (duration ?? 0) >= 2;

  function onFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setLocalError(null);
    if (!file) return;
    if (!/^audio\//.test(file.type) && !/\.(wav|mp3|m4a|aac|flac)$/i.test(file.name)) {
      setLocalError("请上传音频文件：wav / mp3 / m4a / aac / flac");
      return;
    }
    if (file.size > MAX_AUDIO_SIZE) {
      setLocalError("音频不能超过 20MB");
      return;
    }
    setUploadFile(file);
    onUploadAudio(file, URL.createObjectURL(file));
  }

  function clearUploadedAudio() {
    setUploadFile(null);
    setLocalError(null);
    if (fileRef.current) fileRef.current.value = "";
    onClearAudio();
  }

  return (
    <div className="glass rounded-2xl p-4 md:p-5 space-y-4 animate-rise">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-base font-semibold text-zinc-50">口播音频</h3>
        {ready && (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[11px] text-emerald-300">
            <CheckCircle2 className="size-3" />
            可用于合成
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/25 p-1 border border-white/8">
        <SourceButton
          active={source === "extracted"}
          label="从视频提取"
          onClick={() => onSourceChange("extracted")}
        />
        <SourceButton
          active={source === "uploaded"}
          label="上传音频"
          onClick={() => onSourceChange("uploaded")}
        />
        <SourceButton
          active={source === "generated"}
          label="AI 生成"
          onClick={() => onSourceChange("generated")}
        />
      </div>

      <div className="rounded-xl border border-white/10 bg-black/25 p-3 space-y-2">
        <div className="flex items-start gap-2 text-xs text-ink-300">
          <Volume2 className="size-4 mt-0.5 shrink-0 text-iris-300" />
          <div className="leading-relaxed">{sourceDescription(source)}</div>
        </div>
        {typeof duration === "number" && (
          <div className="text-[11px] text-ink-300 tabular-nums">
            时长：{formatDuration(duration)}
          </div>
        )}
      </div>

      {source === "extracted" && (
        <button
          type="button"
          onClick={onExtract}
          disabled={!videoReady || extracting}
          className={primaryButtonClass(!videoReady || extracting)}
        >
          {extracting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              正在提取音频
            </>
          ) : (
            <>
              <RefreshCw className="size-4" />
              {audioUrl ? "重新提取音频" : "从视频提取音频"}
            </>
          )}
        </button>
      )}

      {source === "uploaded" && (
        <div className="space-y-3">
          <input
            ref={fileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={onFileChange}
          />
          {!uploadFile ? (
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="w-full rounded-xl border border-dashed border-white/15 bg-white/[0.02] hover:bg-white/[0.04] hover:border-iris-400/40 transition p-5 flex flex-col items-center gap-2 text-ink-200"
            >
              <div className="size-10 rounded-xl bg-iris-500/15 text-iris-300 grid place-items-center">
                <Upload className="size-5" />
              </div>
              <div className="text-sm">上传单独口播音频</div>
              <div className="text-[11px] text-ink-400">
                wav / mp3 / m4a / aac / flac，不超过 20MB
              </div>
            </button>
          ) : (
            <div className="rounded-xl border border-white/10 bg-black/30 p-3">
              <div className="flex items-center gap-3">
                <Mic className="size-4 text-iris-300 shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="text-sm text-zinc-50 truncate">{uploadFile.name}</div>
                  <div className="text-[11px] text-ink-300">
                    {formatBytes(uploadFile.size)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={clearUploadedAudio}
                  className="text-[11px] text-ink-300 hover:text-ink-100"
                >
                  移除
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {source === "generated" && (
        <div className="space-y-3">
          <div className="space-y-2">
            <div className="text-xs font-medium text-ink-200">选择音色</div>
            <div className="grid grid-cols-2 gap-2">
              {VOICE_PRESETS.map((voice) => (
                <button
                  key={voice.id}
                  type="button"
                  onClick={() => onVoiceChange(voice.id)}
                  className={cn(
                    "rounded-xl border px-3 py-2 text-left transition",
                    selectedVoice === voice.id
                      ? "border-iris-400/60 bg-iris-500/15 text-zinc-50"
                      : "border-white/10 bg-black/25 text-ink-300 hover:text-zinc-100 hover:border-white/20"
                  )}
                >
                  <div className="text-sm font-medium">{voice.label}</div>
                  <div className="text-[11px] text-ink-400">{voice.description}</div>
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={onGenerate}
            disabled={loading || !text.trim()}
            className={primaryButtonClass(loading || !text.trim())}
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                正在生成音频
              </>
            ) : (
              <>
                <RefreshCw className="size-4" />
                {audioUrl ? "重新生成音频" : "用 CosyVoice 生成"}
              </>
            )}
          </button>
        </div>
      )}

      {source === "extracted" && !videoReady && (
        <p className="text-xs text-ink-400">请先上传视频。</p>
      )}
      {source === "generated" && !text.trim() && (
        <p className="text-xs text-ink-400">请先准备口播文案。</p>
      )}
      {source === "generated" && transcribing && (
        <p className="text-xs text-ink-400">
          正在转写出镜视频原声。已选本地音色时不会等待这一步。
        </p>
      )}
      {source === "generated" && !transcribing && !referenceReady && (
        <p className="text-xs text-ink-400">
          AI 配音将使用已选本地音色作为参考音频。
        </p>
      )}

      {audioUrl && (
        <div className="rounded-xl border border-white/10 bg-black/30 p-3 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="text-xs uppercase tracking-wider text-ink-300">
              试听当前音频
            </div>
            <a
              href={audioUrl}
              download="avatar-audio.wav"
              className="inline-flex items-center gap-1 text-[11px] text-ink-200 hover:text-ink-50"
            >
              <Download className="size-3" />
              下载
            </a>
          </div>
          <audio
            ref={audioRef}
            src={audioUrl}
            controls
            className="w-full h-10"
            onLoadedMetadata={(e) => {
              if (source === "uploaded" && uploadFile) {
                onUploadAudio(uploadFile, audioUrl, e.currentTarget.duration);
              }
            }}
          />
          {duration !== undefined && duration < 2 && (
            <p className="text-[11px] text-rose-300">
              音频太短，暂不建议进入 Duix。请换一段更长的音频。
            </p>
          )}
        </div>
      )}

      {(localError || error || warning) && (
        <p className={cn("text-xs", localError || error ? "text-rose-400/90" : "text-amber-400/90")}>
          {localError || error || warning}
        </p>
      )}
    </div>
  );
}

function SourceButton({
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
        "rounded-lg px-2 py-2 text-[11px] font-medium transition",
        active
          ? "bg-iris-500/20 text-zinc-50 border border-iris-400/40"
          : "text-ink-300 hover:text-zinc-100 hover:bg-white/[0.04]"
      )}
    >
      {label}
    </button>
  );
}

function sourceDescription(source: AudioSource): string {
  if (source === "extracted") {
    return "适合上传一条带声音的视频，系统先把原音频抽出来，试听满意后直接合成。";
  }
  if (source === "uploaded") {
    return "适合视频和口播音频分开准备的情况，可以上传录音或外部 TTS 音频。";
  }
  return "使用 CosyVoice 根据口播文案和已选本地音色生成新的口播音频。";
}

function primaryButtonClass(disabled: boolean): string {
  return cn(
    "w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition",
    disabled
      ? "bg-white/5 text-ink-400 cursor-not-allowed"
      : "gradient-iris text-white hover:brightness-110 active:scale-[0.99] ring-glow"
  );
}
