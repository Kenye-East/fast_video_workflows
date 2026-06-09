"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Sparkles,
  Workflow,
  X as XIcon,
} from "lucide-react";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { LinkInput } from "@/components/LinkInput";
import { VideoPreview, type VideoMeta } from "@/components/VideoPreview";
import { RewritePanel } from "@/components/RewritePanel";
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

export default function Home() {
  // 步骤状态
  const [videoMeta, setVideoMeta] = useState<VideoMeta | undefined>();
  const [originalText, setOriginalText] = useState("");
  const [rewritten, setRewritten] = useState("");
  const [videoUrl, setVideoUrl] = useState<string | undefined>();
  const [taskId, setTaskId] = useState<string | undefined>();
  const [avatarStatus, setAvatarStatus] = useState<AvatarStatus | undefined>();
  const [avatarError, setAvatarError] = useState<string | undefined>();
  const [avatarWarning, setAvatarWarning] = useState<string | undefined>();

  // BGM + 封面
  const [bgmUrl, setBgmUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverText, setCoverText] = useState<string>("");
  const [publishTitle, setPublishTitle] = useState<string>("");
  const [publishDesc, setPublishDesc] = useState<string>("");
  const [publishTags, setPublishTags] = useState<string[]>([]);

  // 加载
  const [parsing, setParsing] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [parseProgress, setParseProgress] = useState<{
    label: string;
    percent: number;
  } | null>(null);
  const [autoRewritePending, setAutoRewritePending] = useState(false);

  // 全局错误
  const [globalError, setGlobalError] = useState<string | null>(null);

  // 悬浮工作流 tooltip —— click toggle + 点外面关
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const workflowRef = useRef<HTMLDivElement | null>(null);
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
      {
        id: "link",
        label: "开始解析",
        hint: "自动提取原视频口播内容",
        status: parsing ? "active" : videoMeta ? "done" : "pending",
      },
      {
        id: "video",
        label: "转写文案",
        hint: "自动提取原视频口播内容",
        status: originalText
          ? "done"
          : videoMeta
            ? "active"
            : "pending",
      },
      {
        id: "rewrite",
        label: "仿写改写",
        hint: "按原爆款改写为可发",
        status: rewritten
          ? "done"
          : originalText
            ? "active"
            : "pending",
      },
      {
        id: "avatar",
        label: "数字人成片",
        hint: "上传真人出镜短视频 + 烧录字幕",
        status: videoUrl ? "done" : rewritten ? "active" : "pending",
      },
      {
        id: "bgm",
        label: "BGM 配乐",
        hint: "从曲库随机 / 试听 / 选中",
        status: bgmUrl ? "done" : videoUrl ? "active" : "pending",
      },
      {
        id: "cover",
        label: "封面生成",
        hint: "首帧 + 艺术字 · 多风格随机",
        status: coverUrl ? "done" : videoUrl ? "active" : "pending",
      },
      {
        id: "publish",
        label: "一键发布",
        hint: "抖音 / 小红书 / B 站多平台分发",
        status: videoUrl ? "active" : "pending",
      },
    ],
    [parsing, videoMeta, originalText, rewritten, videoUrl, bgmUrl, coverUrl],
  );

  // ==== API 调用 ====
  async function handleParse(url: string) {
    setGlobalError(null);
    setParsing(true);
    setAutoRewritePending(true);
    setParseProgress({ label: "正在识别分享链接", percent: 8 });
    let succeeded = false;
    const progressTimer = window.setInterval(() => {
      setParseProgress((current) => {
        if (!current) return current;
        if (current.percent >= 88) return current;
        const next = current.percent + (current.percent < 35 ? 8 : 4);
        return {
          label: next < 35 ? "正在解析视频信息" : "正在下载视频，请稍候",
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
        sourceVideoUrl?: string;
        coverUrl?: string;
        title?: string;
        author?: string;
        duration?: number;
      }> = await res.json();
      if (!data.ok) throw new Error(data.error);
      succeeded = true;
      setParseProgress({ label: "正在加载视频，准备自动转写", percent: 94 });
      setVideoMeta({
        videoUrl: data.videoUrl,
        cover: data.coverUrl,
        title: data.title,
        author: data.author,
        duration: data.duration,
      });
      setOriginalText("");
      setRewritten("");
      setVideoUrl(undefined);
      setTaskId(undefined);
      setAvatarStatus(undefined);
      setAvatarError(undefined);
      setAvatarWarning(undefined);
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "解析失败");
    } finally {
      window.clearInterval(progressTimer);
      setParsing(false);
      if (!succeeded) {
        window.setTimeout(() => setParseProgress(null), 1200);
      }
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
          context: {
            title: videoMeta?.title,
            author: videoMeta?.author,
          },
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
      // 同步把改写结果分发到下游各面板      if (data.coverText) setCoverText(data.coverText);
      if (data.title) setPublishTitle(data.title);
      if (data.desc) setPublishDesc(data.desc);
      if (data.tags?.length) setPublishTags(data.tags);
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

  async function handleAvatar(input: {
    videoFile: File;
    burnSubtitle: boolean;
  }) {
    setGlobalError(null);
    setAvatarLoading(true);
    setAvatarError(undefined);
    setAvatarWarning(undefined);
    setAvatarStatus("pending");
    setVideoUrl(undefined);
    try {
      const form = new FormData();
      form.set("video", input.videoFile);
      form.set("text", rewritten);
      form.set("burnSubtitle", String(input.burnSubtitle));
      form.set("sync", "false");
      const res = await fetch("/api/avatar", {
        method: "POST",
        body: form,
      });
      const data: ApiRes<{ taskId: string; videoUrl?: string; warning?: string }> =
        await res.json();
      if (!data.ok) throw new Error(data.error);
      if (data.warning) setAvatarWarning(data.warning);
      setTaskId(data.taskId);
      setAvatarStatus("processing");
      pollAvatar(data.taskId);
    } catch (e) {
      setAvatarError(e instanceof Error ? e.message : "提交合成失败");
      setAvatarStatus("failed");
    } finally {
      setAvatarLoading(false);
    }
  }

  async function pollAvatar(id: string) {
    const start = Date.now();
    const tick = async () => {
      try {
        const res = await fetch(
          `/api/avatar?taskId=${encodeURIComponent(id)}`,
          { cache: "no-store" }
        );
        const data: ApiRes<{
          status: AvatarStatus;
          videoUrl?: string;
          error?: string;
        }> = await res.json();
        if (!data.ok) throw new Error(data.error);
        setAvatarStatus(data.status);
        if (data.status === "done" && data.videoUrl) {
          setVideoUrl(data.videoUrl);
          return;
        }
        if (data.status === "failed") {
          setAvatarError(data.error || "合成失败");
          return;
        }
        if (Date.now() - start > 130_000) {
          setAvatarError("轮询超时");
          setAvatarStatus("failed");
          return;
        }
        setTimeout(tick, 3000);
      } catch (e) {
        setAvatarError(e instanceof Error ? e.message : "轮询失败");
        setAvatarStatus("failed");
      }
    };
    tick();
  }

  // ==== 视图 ====
  return (
    <div className="flex flex-col min-h-full">
      <Header />

      <main className="flex-1">
        {/* 顶部 Hero 区，不再展示技术框架 */}
        <section className="mx-auto max-w-[1600px] px-4 md:px-8 pt-8 md:pt-12 pb-4">
          <div className="flex flex-col items-center text-center gap-3 animate-fade-in">
            <h1 className="text-2xl md:text-4xl font-semibold tracking-tight leading-tight max-w-3xl">
              粘贴抖音链接，              <span className="gradient-text"> 一键生成你的口播成片</span>
            </h1>
            <p className="text-sm md:text-base text-ink-300 max-w-2xl">
              拆解爆款文案 · 改写原创口播 · 上传真人短视频
              <br className="hidden md:block" />
              自动加滤镜 + 配音 + 字幕烧录 · 多平台一键发布            </p>
          </div>
        </section>

        {/* 三列横排工作区 */}
        <section className="mx-auto max-w-[1600px] px-4 md:px-8 pb-12">
          {globalError && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/5 p-3 text-sm text-rose-200/90">
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <div className="flex-1">
                <div className="font-medium">出错了</div>
                <div className="text-xs text-rose-200/80 mt-0.5">
                  {globalError}
                </div>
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

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 列 1：解析 + 转写 + 改写 */}
            <div className="space-y-5">
              <section className="animate-rise">
                <LinkInput
                  onParse={handleParse}
                  loading={parsing}
                  progress={parseProgress}
                />
              </section>
              <section className="animate-rise">
                <VideoPreview
                  key={videoMeta?.videoUrl ?? "empty"}
                  meta={videoMeta}
                  loading={parsing}
                  onReady={handleVideoReady}
                  onTranscript={handleTranscript}
                />
              </section>
              <section className="animate-rise">
                <RewritePanel
                  originalText={originalText}
                  rewritten={rewritten}
                  loading={rewriting}
                  onRewrite={handleRewrite}
                  onChange={setRewritten}
                />
              </section>
            </div>

            {/* 列 2：数字人 + BGM + 封面 */}
            <div className="space-y-5">
              <section className="animate-rise">
                <AvatarPanel
                  text={rewritten}
                  videoUrl={videoUrl}
                  loading={avatarLoading}
                  taskId={taskId}
                  status={avatarStatus}
                  error={avatarError}
                  warning={avatarWarning}
                  onSynthesize={handleAvatar}
                  onPoll={async (id) => {
                    setAvatarStatus("processing");
                    await pollAvatar(id);
                  }}
                />
              </section>
              <section className="animate-rise">
                <BgmPanel selected={bgmUrl} onChange={setBgmUrl} />
              </section>
              <section className="animate-rise">
                <CoverPanel
                  videoUrl={videoUrl}
                  defaultText={(videoMeta?.title ?? "").slice(0, 20) || "今日话题"}
                  coverText={coverText}
                  coverUrl={coverUrl}
                  onChange={setCoverUrl}
                />
              </section>
            </div>

            {/* 列 3：成品预览 + 多平台发布 */}
            <div className="space-y-5">
              <section className="animate-rise">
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
                />
              </section>
              <section className="animate-rise">
                <PublishPanel
                  videoUrl={videoUrl}
                  coverUrl={coverUrl}
                  defaultTitle={publishTitle || videoMeta?.title || ""}
                  defaultDesc={publishDesc || rewritten.slice(0, 200)}
                  defaultTags={publishTags.length ? publishTags : ["口播", "仿写"]}
                />
              </section>
            </div>
          </div>
        </section>
      </main>

      {/* 悬浮工作流 tooltip */}
      <div ref={workflowRef} className="fixed right-4 bottom-4 z-40">
        {/* 触发按钮 */}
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

        {/* Tooltip 主体 */}
        {workflowOpen && (
          <div
            className="absolute bottom-12 right-0 w-80 bg-zinc-900 border border-white/15 rounded-2xl p-4 shadow-2xl shadow-black/50 animate-rise"
          >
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
            <div className="mt-3 rounded-lg border border-white/10 bg-white/[0.04] p-2.5 text-[10.5px] leading-relaxed text-zinc-300">
              <div className="flex items-center gap-1.5 mb-1 text-zinc-100">
                <Sparkles className="size-3 text-iris-300" />
                <span>使用提示</span>
              </div>
              <ul className="space-y-0.5">
                <li>· 首次自动转写需要下载本地处理资源</li>
                <li>· 改写能力需先配置可用密钥</li>
                <li>· 成片能力需连接本地生成服务</li>
                <li>· 真实发布需勾选「真实发布」开关</li>
              </ul>
            </div>
            <div className="mt-2 text-[10px] text-ink-400 px-1">
              悬浮 / 点击以保持显示
            </div>
          </div>
        )}
      </div>

      <Footer />
    </div>
  );
}
