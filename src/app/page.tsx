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
  // 姝ラ鐘舵??  const [videoMeta, setVideoMeta] = useState<VideoMeta | undefined>();
  const [originalText, setOriginalText] = useState("");
  const [rewritten, setRewritten] = useState("");
  const [videoUrl, setVideoUrl] = useState<string | undefined>();
  const [taskId, setTaskId] = useState<string | undefined>();
  const [avatarStatus, setAvatarStatus] = useState<AvatarStatus | undefined>();
  const [avatarError, setAvatarError] = useState<string | undefined>();
  const [avatarWarning, setAvatarWarning] = useState<string | undefined>();

  // BGM + 灏侀潰
  const [bgmUrl, setBgmUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverText, setCoverText] = useState<string>("");
  const [publishTitle, setPublishTitle] = useState<string>("");
  const [publishDesc, setPublishDesc] = useState<string>("");
  const [publishTags, setPublishTags] = useState<string[]>([]);

  // 鍔犺浇
  const [parsing, setParsing] = useState(false);
  const [rewriting, setRewriting] = useState(false);
  const [avatarLoading, setAvatarLoading] = useState(false);
  const [parseProgress, setParseProgress] = useState<{
    label: string;
    percent: number;
  } | null>(null);
  const [autoRewritePending, setAutoRewritePending] = useState(false);

  // 鍏ㄥ眬閿欒
  const [globalError, setGlobalError] = useState<string | null>(null);

  // 鎮诞宸ヤ綔tooltip 鈥攃lick toggle + 鐐瑰闈㈠叧  const [workflowOpen, setWorkflowOpen] = useState(false);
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
        label: "寮?濮嬭В鏋?,
        hint: "绮樿创鎶栭煶鍒嗕韩閾炬帴锛岃嚜鍔ㄦ棤姘村嵃瑙ｆ瀽",
        status: parsing ? "active" : videoMeta ? "done" : "pending",
      },
      {
        id: "video",
        label: "杞啓鏂囨",
        hint: "鑷姩鎻愬彇鍘熻棰戝彛鎾唴瀹?,
        status: originalText
          ? "done"
          : videoMeta
            ? "active"
            : "pending",
      },
      {
        id: "rewrite",
        label: "浠垮啓鏀瑰啓",
        hint: "鎸夊師鑺傚鏀瑰啓涓哄彲蹇电ǹ",
        status: rewritten
          ? "done"
          : originalText
            ? "active"
            : "pending",
      },
      {
        id: "avatar",
        label: "鏁板瓧浜烘垚鐗?,
        hint: "涓婁紶鐪熶汉鍑洪暅鐭棰?+ 鐑у綍瀛楀箷",
        status: videoUrl ? "done" : rewritten ? "active" : "pending",
      },
      {
        id: "bgm",
        label: "BGM 閰嶄箰",
        hint: "浠庢洸搴撻殢鏈?/ 璇曞惉 / 閫変腑",
        status: bgmUrl ? "done" : videoUrl ? "active" : "pending",
      },
      {
        id: "cover",
        label: "灏侀潰鐢熸垚",
        hint: "棣栧抚 + 鑹烘湳路 澶氶鏍奸殢,
        status: coverUrl ? "done" : videoUrl ? "active" : "pending",
      },
      {
        id: "publish",
        label: "涓?閿彂甯?,
        hint: "鎶栭煶 / 灏忕孩涔?/ B 绔欏骞冲彴鍒嗗彂",
        status: videoUrl ? "active" : "pending",
      },
    ],
    [parsing, videoMeta, originalText, rewritten, videoUrl, bgmUrl, coverUrl],
  );

  // ==== API 璋冪敤 ====
  async function handleParse(url: string) {
    setGlobalError(null);
    setParsing(true);
    setAutoRewritePending(true);
    setParseProgress({ label: "姝ｅ湪璇嗗埆鍒嗕韩閾炬帴", percent: 8 });
    let succeeded = false;
    const progressTimer = window.setInterval(() => {
      setParseProgress((current) => {
        if (!current) return current;
        if (current.percent >= 88) return current;
        const next = current.percent + (current.percent < 35 ? 8 : 4);
        return {
          label: next < 35 ? "姝ｅ湪瑙ｆ瀽瑙嗛淇℃伅" : "姝ｅ湪涓嬭浇瑙嗛锛岃绋嶅??,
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
      setParseProgress({ label: "姝ｅ湪鍔犺浇瑙嗛锛屽噯澶囪嚜鍔ㄨ浆鍐?, percent: 94 });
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
      setGlobalError(e instanceof Error ? e.message : "瑙ｆ瀽澶辫触");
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
      // 鍚屾鎶婃敼鍐欑粨鏋滃垎鍙戝埌涓嬫父鍚勯潰鏉?      if (data.coverText) setCoverText(data.coverText);
      if (data.title) setPublishTitle(data.title);
      if (data.desc) setPublishDesc(data.desc);
      if (data.tags?.length) setPublishTags(data.tags);
    } catch (e) {
      setGlobalError(e instanceof Error ? e.message : "鏀瑰啓澶辫触");
    } finally {
      setRewriting(false);
    }
  }

  async function handleRewrite(style: string) {
    await runRewrite(originalText, style);
  }

  async function handleTranscript(text: string) {
    setOriginalText(text);
    if (autoRewritePending && text.startsWith("杞啓澶辫触")) {
      setAutoRewritePending(false);
      return;
    }
    if (autoRewritePending && text.trim()) {
      setAutoRewritePending(false);
      await runRewrite(text, "colloquial");
    }
  }

  function handleVideoReady() {
    setParseProgress({ label: "瑙嗛鍔犺浇瀹屾垚锛屾鍦ㄨ嚜鍔ㄨ浆鍐?, percent: 100 });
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
      setAvatarError(e instanceof Error ? e.message : "鎻愪氦鍚堟垚澶辫触");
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
          setAvatarError(data.error || "鍚堟垚澶辫触");
          return;
        }
        if (Date.now() - start > 130_000) {
          setAvatarError("杞瓒呮椂");
          setAvatarStatus("failed");
          return;
        }
        setTimeout(tick, 3000);
      } catch (e) {
        setAvatarError(e instanceof Error ? e.message : "杞澶辫触");
        setAvatarStatus("failed");
      }
    };
    tick();
  }

  // ==== 瑙嗗浘 ====
  return (
    <div className="flex flex-col min-h-full">
      <Header />

      <main className="flex-1">
        {/* 椤堕儴 Hero 鍖猴紝涓嶅啀灞曠ず鎶?鏈鏋?*/}
        <section className="mx-auto max-w-[1600px] px-4 md:px-8 pt-8 md:pt-12 pb-4">
          <div className="flex flex-col items-center text-center gap-3 animate-fade-in">
            <h1 className="text-2xl md:text-4xl font-semibold tracking-tight leading-tight max-w-3xl">
              绮樿创鎶栭煶閾炬帴锛?              <span className="gradient-text"> 涓?閿敓鎴愪綘鐨勫彛鎾垚鐗?/span>
            </h1>
            <p className="text-sm md:text-base text-ink-300 max-w-2xl">
              鎷嗙垎娆炬枃妗埪? 鏀瑰啓鍘熷垱鍙ｆ挱 路 涓婁紶鐪熶汉鐭棰?              <br className="hidden md:block" />
              鑷姩鍏嬮殕澶栬矊 + 澹伴煶 + 瀛楀箷鐑у綍 路 澶氬钩鍙颁竴閿彂甯?            </p>
          </div>
        </section>

        {/* 涓夊垪妯帓宸ヤ綔鍖?*/}
        <section className="mx-auto max-w-[1600px] px-4 md:px-8 pb-12">
          {globalError && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/5 p-3 text-sm text-rose-200/90">
              <AlertCircle className="size-4 mt-0.5 shrink-0" />
              <div className="flex-1">
                <div className="font-medium">鍑洪敊/div>
                <div className="text-xs text-rose-200/80 mt-0.5">
                  {globalError}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setGlobalError(null)}
                className="text-xs text-rose-200/70 hover:text-rose-100"
              >
                鍏抽棴
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* 鍒? 1锛氳В鏋?+ 杞啓 + 鏀瑰啓 */}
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

            {/* 鍒? 2锛氭暟瀛椾汉 + BGM + 灏侀潰 */}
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
                  defaultText={(videoMeta?.title ?? "").slice(0, 20) || "浠婃棩璇濋"}
                  coverText={coverText}
                  coverUrl={coverUrl}
                  onChange={setCoverUrl}
                />
              </section>
            </div>

            {/* 鍒? 3锛氭垚鍝侀瑙? + 澶氬钩鍙板彂甯?*/}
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
                  defaultTags={publishTags.length ? publishTags : ["鍙ｆ挱", "浠垮啓"]}
                />
              </section>
            </div>
          </div>
        </section>
      </main>

      {/* 鎮诞宸ヤ綔tooltip */}
      <div ref={workflowRef} className="fixed right-4 bottom-4 z-40">
        {/* 瑙﹀彂鎸夐挳 */}
        <button
          type="button"
          onClick={() => setWorkflowOpen((v) => !v)}
          aria-label="鏌ョ湅宸ヤ綔娴?
          className={cn(
            "group relative inline-flex items-center gap-2 rounded-full pl-3 pr-4 py-2.5 text-xs font-semibold transition",
            "bg-zinc-800 border border-white/25 text-zinc-50 shadow-md shadow-black/30 hover:border-white/40 hover:bg-zinc-700"
          )}
        >
          <Workflow className="size-3.5 text-zinc-300" />
          <span>宸ヤ綔/span>
          <span className="ml-1 inline-flex size-5 items-center justify-center rounded-full bg-white/15 text-zinc-50 text-[10px] font-bold tabular-nums">
            {steps.filter((s) => s.status === "done").length}
            <span className="text-zinc-300">/{steps.length}</span>
          </span>
        </button>

        {/* Tooltip 涓讳綋 */}
        {workflowOpen && (
          <div
            className="absolute bottom-12 right-0 w-80 bg-zinc-900 border border-white/15 rounded-2xl p-4 shadow-2xl shadow-black/50 animate-rise"
          >
            <div className="flex items-center justify-between mb-2">
              <div className="text-xs uppercase tracking-wider font-semibold text-zinc-100">
                褰撳墠杩涘害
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
                <span>浣跨敤鎻愮ず</span>
              </div>
              <ul className="space-y-0.5">
                <li>路 棣栨鑷姩杞啓闇?瑕佷笅杞芥湰鍦板鐞嗚祫婧?/li>
                <li>路 鏀瑰啓鑳藉姏闇?鍏堥厤缃彲鐢ㄥ瘑閽?/li>
                <li>路 鎴愮墖鑳藉姏闇?杩炴帴鏈湴鐢熸垚鏈嶅姟</li>
                <li>路 鐪熷疄鍙戝竷闇?鍕鹃?夈?岀湡瀹炲彂甯冦?嶅紑鍏?/li>
              </ul>
            </div>
            <div className="mt-2 text-[10px] text-ink-400 px-1">
              鎮诞 / 鐐瑰嚮浠ヤ繚鎸佹樉绀?            </div>
          </div>
        )}
      </div>

      <Footer />
    </div>
  );
}
