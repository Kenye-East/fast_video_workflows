"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, Eye, Workflow, X as XIcon } from "lucide-react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { LinkInput } from "@/components/LinkInput";
import { VideoPreview, type VideoMeta } from "@/components/VideoPreview";
import { RewritePanel } from "@/components/RewritePanel";
import { AvatarSourcePanel, type MaterialMode } from "@/components/AvatarSourcePanel";
import {
  AvatarAudioPanel,
  VOICE_PRESETS,
  type AudioSource,
  type VoicePresetId,
} from "@/components/AvatarAudioPanel";
import { AvatarPanel } from "@/components/AvatarPanel";
import { PublishPanel } from "@/components/PublishPanel";
import { BgmPanel } from "@/components/BgmPanel";
import { CoverPanel } from "@/components/CoverPanel";
import { FinalPreview } from "@/components/FinalPreview";
import { StepIndicator, type Step } from "@/components/StepIndicator";
import { cn } from "@/lib/utils";

type ApiOk<T> = { ok: true } & T;
type ApiErr = { ok: false; error: string; code?: string };
type ApiRes<T> = ApiOk<T> | ApiErr;
type AvatarStatus = "pending" | "processing" | "done" | "failed";
type PreviewTarget =
  | { type: "avatar-video"; url: string; title: string }
  | { type: "audio"; url: string; title: string };

const AVATAR_POLL_TIMEOUT_MS = 5 * 60 * 1000;
// 测试环境才允许"使用测试成片"按钮，避免 PRD 环境误用
const IS_DEV = process.env.NODE_ENV === "development";

export default function Home() {
  const [videoMeta, setVideoMeta] = useState<VideoMeta | undefined>();
  const [originalText, setOriginalText] = useState("");
  const [rewritten, setRewritten] = useState("");

  const [materialMode, setMaterialMode] = useState<MaterialMode>("single");
  const [audioSource, setAudioSource] = useState<AudioSource>("extracted");
  const [avatarVideoFile, setAvatarVideoFile] = useState<File | null>(null);
  const [avatarVideoPreviewUrl, setAvatarVideoPreviewUrl] = useState<string | null>(null);
  const [avatarReferenceText, setAvatarReferenceText] = useState("");
  const [avatarTranscribing, setAvatarTranscribing] = useState(false);
  const [avatarTranscribeError, setAvatarTranscribeError] = useState<string | undefined>();
  const [avatarTranscribeInfo, setAvatarTranscribeInfo] = useState<{
    status?: string;
    progress?: number;
  } | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | undefined>();
  const [audioDuration, setAudioDuration] = useState<number | undefined>();
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioExtracting, setAudioExtracting] = useState(false);
  const [audioError, setAudioError] = useState<string | undefined>();
  const [audioWarning, setAudioWarning] = useState<string | undefined>();
  const [selectedVoice, setSelectedVoice] = useState<VoicePresetId>("female");

  const [videoUrl, setVideoUrl] = useState<string | undefined>();
  const [taskId, setTaskId] = useState<string | undefined>();
  const [avatarStatus, setAvatarStatus] = useState<AvatarStatus | undefined>();
  const [avatarError, setAvatarError] = useState<string | undefined>();
  const [avatarWarning, setAvatarWarning] = useState<string | undefined>();
  const [avatarProgress, setAvatarProgress] = useState<number | undefined>();
  const [avatarStageLabel, setAvatarStageLabel] = useState<string | undefined>();

  const [bgmUrl, setBgmUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [burnSubtitle, setBurnSubtitle] = useState(true);
  const [coverText, setCoverText] = useState("");
  const [publishTitle, setPublishTitle] = useState("");
  const [publishDesc, setPublishDesc] = useState("");
  const [publishTags, setPublishTags] = useState<string[]>([]);

  const [parsing, setParsing] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [parseProgress, setParseProgress] = useState<{ label: string; percent: number } | null>(null);
  const [autoRewritePending, setAutoRewritePending] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PreviewTarget | null>(null);

  const [workflowOpen, setWorkflowOpen] = useState(false);
  const workflowRef = useRef<HTMLDivElement | null>(null);
  const avatarTranscribeRequestRef = useRef(0);

  useEffect(() => {
    if (!workflowOpen) return;
    function onDown(e: MouseEvent) {
      const el = workflowRef.current;
      if (!el) return;
      if (e.target instanceof Node && el.contains(e.target)) return;
      setWorkflowOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [workflowOpen]);

  const steps: Step[] = useMemo(
    () => [
      { id: "parse", label: "解析视频", hint: "获取原视频与文案", status: parsing ? "active" : videoMeta ? "done" : "pending" },
      { id: "rewrite", label: "改写文案", hint: "整理成原创口播", status: rewritten ? "done" : originalText ? "active" : "pending" },
      { id: "source", label: "出镜视频", hint: "上传真人参考视频", status: avatarVideoFile ? "done" : rewritten ? "active" : "pending" },
      { id: "audio", label: "生成音频", hint: "先试听清晰度", status: audioUrl ? "done" : avatarVideoFile ? "active" : "pending" },
      { id: "avatar", label: "合成成片", hint: "音频通过后进入 Duix", status: videoUrl ? "done" : audioUrl ? "active" : "pending" },
      { id: "cover", label: "封面字幕", hint: "成片后再处理", status: coverUrl ? "done" : videoUrl ? "active" : "pending" },
      { id: "publish", label: "发布", hint: "多平台分发", status: videoUrl ? "active" : "pending" },
    ],
    [parsing, videoMeta, originalText, rewritten, avatarVideoFile, audioUrl, videoUrl, coverUrl]
  );

  function resetGeneratedMedia() {
    setAudioUrl(undefined);
    setAudioDuration(undefined);
    setAudioError(undefined);
    setAudioWarning(undefined);
    setVideoUrl(undefined);
    setTaskId(undefined);
    setAvatarStatus(undefined);
    setAvatarError(undefined);
    setAvatarWarning(undefined);
    setAvatarProgress(undefined);
    setAvatarStageLabel(undefined);
  }

  function clearCurrentAudio() {
    setAudioUrl(undefined);
    setAudioDuration(undefined);
    setAudioError(undefined);
    setAudioWarning(undefined);
    setVideoUrl(undefined);
    setTaskId(undefined);
    setAvatarStatus(undefined);
    setAvatarError(undefined);
    setAvatarWarning(undefined);
    setAvatarProgress(undefined);
    setAvatarStageLabel(undefined);
  }

  function handleMaterialModeChange(mode: MaterialMode) {
    avatarTranscribeRequestRef.current += 1;
    setAvatarTranscribing(false);
    setAvatarTranscribeInfo(null);
    setAvatarTranscribeError(undefined);
    setAvatarReferenceText("");
    if (mode !== "single") {
      void import("@/lib/whisper").then(({ cancelTranscribe }) => {
        cancelTranscribe();
      });
    }
    setMaterialMode(mode);
    clearCurrentAudio();
    setAudioSource(mode === "single" ? "extracted" : "uploaded");
    if (mode === "single" && avatarVideoFile) {
      void transcribeAvatarReference(
        avatarVideoFile,
        avatarTranscribeRequestRef.current
      );
      void handleExtractAudio(avatarVideoFile);
    }
  }

  function handleAudioSourceChange(source: AudioSource) {
    setAudioSource(source);
    clearCurrentAudio();
    if (source === "extracted" && avatarVideoFile) {
      void handleExtractAudio(avatarVideoFile);
    }
  }

  function handleAvatarVideoChange(file: File | null, previewUrl: string | null) {
    avatarTranscribeRequestRef.current += 1;
    const transcribeRequestId = avatarTranscribeRequestRef.current;
    if (avatarVideoPreviewUrl && avatarVideoPreviewUrl !== previewUrl) {
      URL.revokeObjectURL(avatarVideoPreviewUrl);
    }
    setAvatarVideoFile(file);
    setAvatarVideoPreviewUrl(previewUrl);
    resetGeneratedMedia();
    setAvatarReferenceText("");
    setAvatarTranscribeError(undefined);
    if (file) {
      if (materialMode === "single") {
        void transcribeAvatarReference(file, transcribeRequestId);
        setAudioSource("extracted");
        void handleExtractAudio(file);
      }
    }
  }

  /**
   * CosyVoice 零样本克隆要求 prompt_text 与参考音频的实际内容一致，
   * 不能直接用抖音原文代替 —— 这里转写出镜视频自己的音轨作为 referenceText
   */
  async function transcribeAvatarReference(file: File, requestId: number) {
    setAvatarTranscribing(true);
    setAvatarTranscribeInfo({ status: "initiate" });
    try {
      const { getTranscriber } = await import("@/lib/whisper");
      const onProgress = (info: {
        status?: string;
        progress?: number;
        loaded?: number;
        total?: number;
      }) => {
        if (requestId !== avatarTranscribeRequestRef.current) return;
        setAvatarTranscribeInfo({
          status: info.status,
          progress:
            typeof info.progress === "number"
              ? info.progress
              : info.loaded && info.total
                ? Math.round((info.loaded / info.total) * 100)
                : undefined,
        });
      };
      const transcriber = await getTranscriber("small", onProgress);
      if (requestId !== avatarTranscribeRequestRef.current) return;
      setAvatarTranscribeInfo({ status: "ready", progress: 100 });
      const text = await transcriber(file, "zh", onProgress);
      if (requestId !== avatarTranscribeRequestRef.current) return;
      setAvatarReferenceText(text.trim());
    } catch (e) {
      if (requestId !== avatarTranscribeRequestRef.current) return;
      setAvatarTranscribeError(e instanceof Error ? e.message : "参考视频音频转写失败");
    } finally {
      if (requestId === avatarTranscribeRequestRef.current) {
        setAvatarTranscribing(false);
        setAvatarTranscribeInfo(null);
      }
    }
  }

  async function handleLoadTestVideo() {
    setGlobalError(null);
    setParsing(true);
    setParseProgress({ label: "正在加载测试视频", percent: 30 });
    try {
      const res = await fetch("/api/dev/test-video", { method: "POST" });
      const data = await res.json() as { ok: boolean; videoUrl?: string; title?: string; author?: string; duration?: number; error?: string };
      if (!data.ok) throw new Error(data.error ?? "加载失败");
      setParseProgress({ label: "测试视频加载完成", percent: 100 });
      setVideoMeta({ videoUrl: data.videoUrl!, title: data.title, author: data.author, duration: data.duration });
      setOriginalText("");
      setRewritten("");
      setVideoUrl(undefined);
      setTaskId(undefined);
      setAvatarStatus(undefined);
      setAvatarError(undefined);
      setAvatarWarning(undefined);
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "加载测试视频失败");
    } finally {
      setParsing(false);
      setTimeout(() => setParseProgress(null), 1000);
    }
  }

  async function handleParse(url: string) {
    setGlobalError(null);
    setParsing(true);
    setAutoRewritePending(true);
    setParseProgress({ label: "正在解析分享链接", percent: 8 });
    let succeeded = false;
    const progressTimer = window.setInterval(() => {
      setParseProgress((current) => {
        if (!current || current.percent >= 88) return current;
        const next = current.percent + (current.percent < 35 ? 8 : 4);
        return {
          label: next < 35 ? "正在解析视频信息" : "正在下载视频，请稍等",
          percent: Math.min(next, 88),
        };
      });
    }, 900);
    try {
      const res = await fetch("/api/parse-douyin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data: ApiRes<{
        videoUrl: string;
        coverUrl?: string;
        title?: string;
        author?: string;
        duration?: number;
      }> = await res.json();
      if (!data.ok) throw new Error(data.error);
      succeeded = true;
      setParseProgress({ label: "视频已加载，准备自动转写", percent: 94 });
      setVideoMeta({
        videoUrl: data.videoUrl,
        cover: data.coverUrl,
        title: data.title,
        author: data.author,
        duration: data.duration,
      });
      setOriginalText("");
      setRewritten("");
      resetGeneratedMedia();
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "解析失败");
    } finally {
      window.clearInterval(progressTimer);
      setParsing(false);
      if (!succeeded) window.setTimeout(() => setParseProgress(null), 1200);
    }
  }

  async function runRewrite(text: string, style: string) {
    if (!text.trim()) return;
    setGlobalError(null);
    setRewriting(true);
    try {
      const res = await fetch("/api/rewrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalText: text,
          style,
          context: { title: videoMeta?.title, author: videoMeta?.author },
        }),
      });
      const data: ApiRes<{
        rewritten: string;
        coverText: string;
        title: string;
        desc: string;
        tags: string[];
      }> = await res.json();
      if (!data.ok) throw new Error(data.error);
      setRewritten(data.rewritten);
      setCoverText(
        data.coverText?.trim() ||
          data.rewritten.slice(0, 18).replace(/[，。！？.!?\s]/g, "") ||
          "今日话题"
      );
      setPublishTitle(data.title || "");
      setPublishDesc(data.desc || "");
      setPublishTags(data.tags || []);
      resetGeneratedMedia();
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "改写失败");
    } finally {
      setRewriting(false);
    }
  }

  async function handleRewrite(style: string) {
    await runRewrite(originalText, style);
  }

  async function handleTranscript(text: string) {
    setOriginalText(text);
    if (autoRewritePending && text.startsWith("转写失败")) {
      setAutoRewritePending(false);
      return;
    }
    if (autoRewritePending && text.trim()) {
      setAutoRewritePending(false);
      await runRewrite(text, "colloquial");
    }
  }

  function handleVideoReady() {
    setParseProgress({ label: "视频加载完成，正在自动转写", percent: 100 });
    window.setTimeout(() => setParseProgress(null), 1000);
  }

  async function handleExtractAudio(file = avatarVideoFile) {
    if (!file) {
      setAudioError("请先上传视频");
      return;
    }
    setAudioExtracting(true);
    setAudioError(undefined);
    setAudioWarning(undefined);
    setAudioUrl(undefined);
    setAudioDuration(undefined);
    setVideoUrl(undefined);
    try {
      const form = new FormData();
      form.set("video", file);
      const res = await fetch("/api/avatar/extract-audio", {
        method: "POST",
        body: form,
      });
      const data: ApiRes<{ audioUrl: string; duration: number }> = await res.json();
      if (!data.ok) throw new Error(data.error);
      setAudioSource("extracted");
      setAudioUrl(data.audioUrl);
      setAudioDuration(data.duration);
    } catch (e) {
      setAudioError(e instanceof Error ? e.message : "音频提取失败");
    } finally {
      setAudioExtracting(false);
    }
  }

  function handleUploadAudio(file: File, previewUrl: string, duration?: number) {
    void file;
    setAudioSource("uploaded");
    setAudioError(undefined);
    setAudioWarning(undefined);
    setAudioUrl(previewUrl);
    if (typeof duration === "number" && Number.isFinite(duration)) {
      setAudioDuration(duration);
    }
    setVideoUrl(undefined);
    setTaskId(undefined);
    setAvatarStatus(undefined);
    setAvatarError(undefined);
    setAvatarWarning(undefined);
    setAvatarProgress(undefined);
    setAvatarStageLabel(undefined);
  }

  async function handleGenerateAudio() {
    if (!rewritten.trim()) {
      setAudioError("请先准备口播文案");
      return;
    }
    setAudioLoading(true);
    setAudioError(undefined);
    setAudioWarning(undefined);
    setAudioUrl(undefined);
    setAudioDuration(undefined);
    setVideoUrl(undefined);
    try {
      const voice = VOICE_PRESETS.find((item) => item.id === selectedVoice) ?? VOICE_PRESETS[0];
      const voiceRes = await fetch(voice.url, { cache: "no-store" });
      if (!voiceRes.ok) {
        throw new Error(`读取音色样本失败：${voiceRes.status}`);
      }
      const voiceBlob = await voiceRes.blob();
      const form = new FormData();
      if (avatarVideoFile) {
        form.set("video", avatarVideoFile);
      }
      form.set("text", rewritten);
      form.set("referenceText", voice.referenceText);
      form.set(
        "referenceAudio",
        new File([voiceBlob], `${voice.id}.mp3`, { type: voiceBlob.type || "audio/mpeg" })
      );
      const res = await fetch("/api/avatar/audio", { method: "POST", body: form });
      const data: ApiRes<{ audioUrl: string; duration: number; warning?: string }> = await res.json();
      if (!data.ok) throw new Error(data.error);
      setAudioSource("generated");
      setAudioUrl(data.audioUrl);
      setAudioDuration(data.duration);
      setAudioWarning(data.warning);
    } catch (e) {
      setAudioError(e instanceof Error ? e.message : "音频生成失败");
    } finally {
      setAudioLoading(false);
    }
  }

  async function handleAvatar(input: { burnSubtitle: boolean }) {
    if (!avatarVideoFile || !audioUrl) return;
    setGlobalError(null);
    setAvatarLoading(true);
    setAvatarError(undefined);
    setAvatarWarning(undefined);
    setAvatarStatus("pending");
    setAvatarProgress(6);
    setAvatarStageLabel("正在提交视频和已生成音频");
    setVideoUrl(undefined);
    const submitProgressTimer = window.setInterval(() => {
      setAvatarProgress((current) => {
        const value = current ?? 6;
        return value >= 24 ? value : value + 2;
      });
    }, 1200);
    try {
      const audioRes = await fetch(audioUrl, { cache: "no-store" });
      if (!audioRes.ok) throw new Error(`读取音频失败 ${audioRes.status}`);
      const audioBlob = await audioRes.blob();
      let subtitleSegmentsJson: string | undefined;
      if (input.burnSubtitle) {
        setAvatarProgress(12);
        setAvatarStageLabel("\u6b63\u5728\u7528\u672c\u5730 Whisper \u7ed9\u53e3\u64ad\u97f3\u9891\u6253\u65f6\u95f4\u6233");
        const { getTimestampedTranscriber } = await import("@/lib/whisper");
        const transcriber = await getTimestampedTranscriber("small", (info) => {
          const progress =
            typeof info.progress === "number"
              ? info.progress
              : info.loaded && info.total
                ? Math.round((info.loaded / info.total) * 100)
                : undefined;
          if (typeof progress === "number") {
            setAvatarProgress(Math.min(22, 12 + Math.round(progress * 0.1)));
          }
          if (info.status) {
            setAvatarStageLabel(
              info.status === "download" || info.status === "progress"
                ? "\u6b63\u5728\u51c6\u5907\u672c\u5730 Whisper \u8d44\u6e90"
                : info.status === "decode"
                  ? "\u6b63\u5728\u89e3\u7801\u53e3\u64ad\u97f3\u9891"
                  : info.status === "transcribe"
                    ? "\u6b63\u5728\u751f\u6210\u5b57\u5e55\u65f6\u95f4\u6233"
                    : "\u6b63\u5728\u51c6\u5907\u5b57\u5e55\u65f6\u95f4\u6233"
            );
          }
        });
        const subtitleSegments = await transcriber(audioBlob, "zh");
        const usableSegments = subtitleSegments.filter(
          (segment) =>
            segment.text.trim() &&
            Number.isFinite(segment.start) &&
            Number.isFinite(segment.end) &&
            segment.end > segment.start
        );
        if (!usableSegments.length) {
          throw new Error("\u5b57\u5e55\u65f6\u95f4\u6233\u751f\u6210\u5931\u8d25\uff0c\u672a\u8bc6\u522b\u5230\u6709\u6548\u53e3\u64ad\u7247\u6bb5");
        }
        subtitleSegmentsJson = JSON.stringify(usableSegments);
      }
      const form = new FormData();
      form.set("video", avatarVideoFile);
      form.set("audio", new File([audioBlob], "avatar-audio.wav", { type: "audio/wav" }));
      form.set("text", rewritten);
      form.set("referenceText", avatarReferenceText);
      form.set("burnSubtitle", String(input.burnSubtitle));
      if (subtitleSegmentsJson) {
        form.set("subtitleSegments", subtitleSegmentsJson);
      }
      if (bgmUrl) {
        form.set("bgmUrl", bgmUrl);
      }
      form.set("sync", "false");
      const res = await fetch("/api/avatar", { method: "POST", body: form });
      const data: ApiRes<{ taskId: string; videoUrl?: string; warning?: string }> = await res.json();
      if (!data.ok) throw new Error(data.error);
      if (data.warning) setAvatarWarning(data.warning);
      setTaskId(data.taskId);
      setAvatarStatus("processing");
      setAvatarProgress(25);
      setAvatarStageLabel("已提交 Duix，正在生成口型和画面");
      pollAvatar(data.taskId);
    } catch (e) {
      setAvatarError(e instanceof Error ? e.message : "提交合成失败");
      setAvatarStatus("failed");
      setAvatarProgress(undefined);
      setAvatarStageLabel(undefined);
    } finally {
      window.clearInterval(submitProgressTimer);
      setAvatarLoading(false);
    }
  }

  async function pollAvatar(id: string) {
    const start = Date.now();
    const tick = async () => {
      try {
        const res = await fetch(`/api/avatar?taskId=${encodeURIComponent(id)}`, { cache: "no-store" });
        const data: ApiRes<{
          status: AvatarStatus;
          videoUrl?: string;
          error?: string;
          progress?: number;
          warning?: string;
        }> = await res.json();
        if (!data.ok) throw new Error(data.error);
        if (data.warning) setAvatarWarning(data.warning);
        setAvatarStatus(data.status);
        if (typeof data.progress === "number") {
          setAvatarProgress(data.progress);
          setAvatarStageLabel(
            data.progress >= 100
              ? "合成完成"
              : data.progress >= 80
                ? "正在封装成片"
                : data.progress >= 20
                  ? "正在生成数字人口型与画面"
                  : "等待 Duix 调度"
          );
        }
        if (data.status === "done" && data.videoUrl) {
          setVideoUrl(data.videoUrl);
          setAvatarProgress(100);
          setAvatarStageLabel("合成完成");
          return;
        }
        if (data.status === "failed") {
          setAvatarError(data.error || "合成失败");
          setAvatarProgress(undefined);
          setAvatarStageLabel(undefined);
          return;
        }
        if (Date.now() - start > AVATAR_POLL_TIMEOUT_MS) {
          setAvatarError("轮询已暂停，任务可能仍在后台生成。可以稍后手动刷新。");
          setAvatarStatus("processing");
          setAvatarStageLabel("轮询已暂停，任务可能仍在后台生成");
          return;
        }
        setTimeout(tick, 3000);
      } catch (e) {
        setAvatarError(e instanceof Error ? e.message : "轮询失败");
        setAvatarStatus("failed");
        setAvatarProgress(undefined);
        setAvatarStageLabel(undefined);
      }
    };
    tick();
  }

  return (
    <div className="flex flex-col min-h-full">
      <Header />
      <main className="flex-1">
        <section className="mx-auto max-w-[1800px] px-4 md:px-8 pt-8 md:pt-12 pb-4">
          <div className="flex flex-col items-center text-center gap-3 animate-fade-in">
            <h1 className="text-2xl md:text-4xl font-semibold tracking-tight leading-tight max-w-3xl">
              AI 视频工作台
            </h1>
            <p className="text-sm md:text-base text-ink-300 max-w-2xl">
              解析原视频、改写文案、上传出镜视频，先试听生成音频，再进入数字人合成。
            </p>
          </div>
        </section>

        <section className="mx-auto max-w-[1800px] px-4 md:px-8 pb-12">
          {globalError && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/5 p-3 text-sm text-rose-200/90">
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <div className="flex-1">
                <div className="font-medium">出错了</div>
                <div className="text-xs text-rose-200/80 mt-0.5">{globalError}</div>
              </div>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="text-xs text-rose-200/70 hover:text-rose-100"
              >
                关闭
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-4 2xl:grid-cols-5 gap-5">
            <div className="space-y-5">
              <LinkInput
                onParse={handleParse}
                loading={parsing}
                progress={parseProgress}
                onLoadTestVideo={process.env.NODE_ENV === "development" ? handleLoadTestVideo : undefined}
              />
              <VideoPreview
                key={videoMeta?.videoUrl ?? "empty"}
                meta={videoMeta}
                loading={parsing}
                autoTranscribe
                onReady={handleVideoReady}
                onTranscript={handleTranscript}
              />
              <RewritePanel
                originalText={originalText}
                rewritten={rewritten}
                loading={rewriting}
                onRewrite={handleRewrite}
                onChange={(value) => {
                  setRewritten(value);
                  resetGeneratedMedia();
                }}
              />
            </div>

            <div className="space-y-5">
              <AvatarSourcePanel
                mode={materialMode}
                videoFile={avatarVideoFile}
                previewUrl={avatarVideoPreviewUrl}
                onModeChange={handleMaterialModeChange}
                onChange={handleAvatarVideoChange}
              />
              {avatarTranscribing && (
                <div className="rounded-lg border border-white/8 bg-white/[0.02] p-3 text-xs space-y-2">
                  <div className="flex items-center justify-between text-ink-200">
                    <span>
                      {avatarTranscribeInfo?.status === "ready"
                        ? "准备完成，正在提取参考音频…"
                        : avatarTranscribeInfo?.status === "initiate"
                          ? "正在准备本地转写能力…"
                          : avatarTranscribeInfo?.status === "download" ||
                              avatarTranscribeInfo?.status === "progress"
                            ? "正在下载本地转写资源（首次使用，请保持页面打开）…"
                            : avatarTranscribeInfo?.status === "decode"
                              ? "正在解码出镜视频音频…"
                              : avatarTranscribeInfo?.status === "transcribe"
                                ? "正在转写参考音频…"
                                : "处理中…"}
                    </span>
                    <span className="tabular-nums text-ink-300">
                      {typeof avatarTranscribeInfo?.progress === "number"
                        ? `${avatarTranscribeInfo.progress.toFixed(0)}%`
                        : ""}
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-white/5 overflow-hidden">
                    <div
                      className="h-full gradient-cyan transition-[width] duration-200"
                      style={{ width: `${Math.min(100, avatarTranscribeInfo?.progress ?? 0)}%` }}
                    />
                  </div>
                </div>
              )}
              <AvatarAudioPanel
                text={rewritten}
                videoReady={Boolean(avatarVideoFile)}
                source={audioSource}
                selectedVoice={selectedVoice}
                transcribing={avatarTranscribing}
                referenceReady={Boolean(avatarReferenceText.trim())}
                audioUrl={audioUrl}
                duration={audioDuration}
                loading={audioLoading}
                extracting={audioExtracting}
                error={audioError}
                warning={
                  audioWarning ||
                  (avatarTranscribing
                    ? "正在转写出镜视频的参考音频（首次加载会下载 Whisper 模型）..."
                    : avatarTranscribeError
                      ? `出镜视频音频转写失败，将使用改写文案作为参考文本：${avatarTranscribeError}`
                      : undefined)
                }
                onSourceChange={handleAudioSourceChange}
                onVoiceChange={setSelectedVoice}
                onUploadAudio={handleUploadAudio}
                onClearAudio={clearCurrentAudio}
                onExtract={() => handleExtractAudio()}
                onGenerate={handleGenerateAudio}
              />
            </div>

            <div className="space-y-5">
              <BgmPanel selected={bgmUrl} onChange={setBgmUrl} />
              <AvatarPanel
                text={rewritten}
                videoFile={avatarVideoFile}
                audioUrl={audioUrl}
                audioDuration={audioDuration}
                loading={avatarLoading}
                taskId={taskId}
                status={avatarStatus}
                progress={avatarProgress}
                stageLabel={avatarStageLabel}
                error={avatarError}
                warning={avatarWarning}
                burnSubtitle={burnSubtitle}
                onBurnSubtitleChange={setBurnSubtitle}
                onSynthesize={handleAvatar}
                onPoll={async (id) => {
                  setAvatarStatus("processing");
                  await pollAvatar(id);
                }}
              />
              <FinalPreview
                meta={
                  videoUrl
                    ? {
                        videoUrl,
                        cover: videoMeta?.cover,
                        title: publishTitle || videoMeta?.title,
                        author: videoMeta?.author,
                        duration: videoMeta?.duration,
                      }
                    : undefined
                }
                loading={avatarLoading}
                onUseTestVideo={
                  IS_DEV
                    ? () => setVideoUrl("/6eb9bb70-eb31-4e3f-abe4-3d676c5319f1.mp4")
                    : undefined
                }
                testVideoLabel={
                  IS_DEV
                    ? "使用 public/6eb9bb70-eb31-4e3f-abe4-3d676c5319f1.mp4 当作成片"
                    : undefined
                }
              />
            </div>

            <div className="space-y-5">
              <CoverPanel
                videoUrl={videoUrl}
                defaultText={(videoMeta?.title ?? "").slice(0, 20) || "今日话题"}
                coverText={coverText}
                coverUrl={coverUrl}
                onChange={setCoverUrl}
              />
            </div>

            <div className="space-y-5">
              <PublishPanel
                videoUrl={videoUrl}
                coverUrl={coverUrl}
                originalText={originalText}
                rewritten={rewritten}
                coverText={coverText}
                defaultTitle={publishTitle || videoMeta?.title || ""}
                defaultDesc={publishDesc}
                defaultTags={publishTags.length ? publishTags : ["口播", "原创"]}
              />
            </div>
          </div>
        </section>
      </main>

      {(avatarVideoPreviewUrl || audioUrl) && (
        <div className="fixed right-4 bottom-20 z-40 flex flex-col gap-2">
          {avatarVideoPreviewUrl && (
            <button
              type="button"
              onClick={() => setPreview({ type: "avatar-video", url: avatarVideoPreviewUrl, title: "出镜视频预览" })}
              className="inline-flex items-center gap-2 rounded-full bg-zinc-800 border border-white/25 px-4 py-2.5 text-xs font-semibold text-zinc-50 shadow-md shadow-black/30 hover:bg-zinc-700"
            >
              <Eye className="size-3.5" />
              预览视频
            </button>
          )}
          {audioUrl && (
            <button
              type="button"
              onClick={() => setPreview({ type: "audio", url: audioUrl, title: "口播音频试听" })}
              className="inline-flex items-center gap-2 rounded-full bg-zinc-800 border border-white/25 px-4 py-2.5 text-xs font-semibold text-zinc-50 shadow-md shadow-black/30 hover:bg-zinc-700"
            >
              <Eye className="size-3.5" />
              预览音频
            </button>
          )}
        </div>
      )}

      <div ref={workflowRef} className="fixed right-4 bottom-4 z-40">
        <button
          type="button"
          onClick={() => setWorkflowOpen((v) => !v)}
          aria-label="查看工作流"
          className={cn(
            "group relative inline-flex items-center gap-2 rounded-full pl-3 pr-4 py-2.5 text-xs font-semibold transition",
            "bg-zinc-800 border border-white/25 text-zinc-50 shadow-md shadow-black/30 hover:border-white/40 hover:bg-zinc-700"
          )}
        >
          <Workflow className="size-3.5 text-zinc-300" />
          <span>工作流</span>
          <span className="ml-1 inline-flex size-5 items-center justify-center rounded-full bg-white/15 text-zinc-50 text-[10px] font-bold tabular-nums">
            {steps.filter((s) => s.status === "done").length}
            <span className="text-zinc-300">/{steps.length}</span>
          </span>
        </button>

        {workflowOpen && (
          <div className="absolute bottom-12 right-0 w-80 bg-zinc-900 border border-white/15 rounded-2xl p-4 shadow-2xl shadow-black/50 animate-rise">
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs uppercase tracking-wider font-semibold text-zinc-100">
                当前进度
              </div>
              <button
                type="button"
                onClick={() => setWorkflowOpen(false)}
                className="size-5 grid place-items-center rounded text-ink-300 hover:text-ink-100 hover:bg-white/5"
              >
                <XIcon className="size-3" />
              </button>
            </div>
            <StepIndicator steps={steps} />
          </div>
        )}
      </div>

      {preview && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm p-4 flex items-center justify-center">
          <div className="w-full max-w-3xl rounded-2xl border border-white/15 bg-zinc-950 p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="text-sm font-semibold text-zinc-100">{preview.title}</div>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="size-8 grid place-items-center rounded-lg text-ink-300 hover:text-ink-100 hover:bg-white/5"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <audio src={preview.url} controls autoPlay className="w-full h-10" />
          </div>
        </div>
      )}

      <Footer />
    </div>
  );
}
