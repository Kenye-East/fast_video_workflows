import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import {
  submitAvatarTask,
  getAvatarStatus,
  waitAvatarDone,
  DuixError,
} from "@/lib/duix";
import { probeMediaDurationSeconds } from "@/lib/audioExtract";
import {
  burnSegmentsToVideo,
  burnTextToVideo,
  type SubtitleSegment,
} from "@/lib/subtitle";
import { stageBytesIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SubmitSchema = z.object({
  /** 用户上传的真人出镜短视频 base64（10-20s，正面清晰口播） */
  videoBase64: z
    .string()
    .min(64, "请上传真人出镜短视频")
    .max(270 * 1024 * 1024),
  /** 改写后的口播文案（默认先由 Fish Speech 合成配音，再交给 Duix） */
  text: z.string().min(1, "口播文案不能为空").max(2000),
  /** 上传参考视频里实际说的话，用于 Fish Speech 声音克隆对齐 */
  referenceText: z.string().max(4000).optional(),
  /**
   * 可选：原始音轨 base64（mp3/wav 等）
   * - 传入时直接作为 audio_url 喂给 Duix，保留传入音频的声音/节奏，忽略 text
   * - 不传时默认使用 text + Fish Speech 朗读改写文案
   */
  audioBase64: z.string().min(64).max(20 * 1024 * 1024).optional(),
  /** 是否在合成后自动烧录字幕到视频底部 */
  burnSubtitle: z.boolean().optional(),
  subtitleSegments: z
    .array(
      z.object({
        text: z.string().min(1).max(120),
        start: z.number().min(0),
        end: z.number().min(0),
      })
    )
    .max(300)
    .optional(),
  /**
   * 可选：背景音乐 URL（/bgm/xxx.mp3）
   * - 传入时会在字幕烧录后用 ffmpeg amix 混入成片（BGM 音量压到 25%）
   * - BGM 时长不足自动 loop，超过则用 -shortest 截断
   */
  bgmUrl: z.string().min(1).max(500).optional(),
  /** sync=true：等待任务完成一次性返回；否则返回 taskId，由前端轮询 */
  sync: z.boolean().optional(),
});

const PollSchema = z.object({
  taskId: z.string().min(1),
});

type AvatarJobMeta = {
  text: string;
  burnSubtitle: boolean;
  subtitleSegments?: SubtitleSegment[];
  bgmUrl?: string;
  burnedUrl?: string;
  burnWarning?: string;
};

declare global {
  var __videoAgentAvatarJobMeta: Map<string, AvatarJobMeta> | undefined;
}

function avatarJobMeta(): Map<string, AvatarJobMeta> {
  if (!globalThis.__videoAgentAvatarJobMeta) {
    globalThis.__videoAgentAvatarJobMeta = new Map();
  }
  return globalThis.__videoAgentAvatarJobMeta;
}

async function readSubmitBody(req: NextRequest): Promise<unknown> {
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const video = form.get("video");
    if (!(video instanceof File)) {
      return {};
    }
    if (!video.type.startsWith("video/")) {
      throw new Error("请上传视频文件");
    }
    if (video.size > 200 * 1024 * 1024) {
      throw new Error("视频不能超过 200MB");
    }
    const buf = Buffer.from(await video.arrayBuffer());

    // 可选：独立上传的音频文件（mp3/wav/m4a）
    const audio = form.get("audio");
    let audioBase64: string | undefined;
    if (audio instanceof File) {
      if (!audio.type.startsWith("audio/")) {
        throw new Error("audio 字段必须是音频文件");
      }
      if (audio.size > 20 * 1024 * 1024) {
        throw new Error("音频不能超过 20MB");
      }
      audioBase64 = Buffer.from(await audio.arrayBuffer()).toString("base64");
    }
    let subtitleSegments: unknown;
    const rawSubtitleSegments = form.get("subtitleSegments");
    if (typeof rawSubtitleSegments === "string" && rawSubtitleSegments.trim()) {
      subtitleSegments = JSON.parse(rawSubtitleSegments);
    }

    return {
      videoBase64: buf.toString("base64"),
      text: String(form.get("text") || ""),
      referenceText: String(form.get("referenceText") || ""),
      audioBase64,
      burnSubtitle: form.get("burnSubtitle") === "true",
      subtitleSegments,
      bgmUrl: (() => {
        const v = form.get("bgmUrl");
        return typeof v === "string" && v.trim() ? v.trim() : undefined;
      })(),
      sync: form.get("sync") === "true",
    };
  }
  return req.json().catch(() => ({}));
}

export async function POST(req: NextRequest) {
  try {
    const json = await readSubmitBody(req);
    const parsed = SubmitSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "参数错误" },
        { status: 400 }
      );
    }
    const { sync, burnSubtitle, subtitleSegments, ...rest } = parsed.data;
    if (!rest.audioBase64) {
      return NextResponse.json(
        { ok: false, error: "请先准备口播音频，再合成数字人视频" },
        { status: 400 }
      );
    }
    const { taskId } = await submitAvatarTask(rest);
    avatarJobMeta().set(taskId, {
      text: rest.text,
      burnSubtitle: Boolean(burnSubtitle),
      subtitleSegments,
      bgmUrl: rest.bgmUrl,
    });
    if (!sync) {
      return NextResponse.json({ ok: true, taskId });
    }
    const done = await waitAvatarDone(taskId, {
      intervalMs: 3000,
      timeoutMs: 180_000,
    });
    if (done.status === "failed") {
      return NextResponse.json(
        { ok: false, error: done.error || "合成失败", taskId },
        { status: 500 }
      );
    }
    let videoUrl = done.videoUrl;
    if ((burnSubtitle || rest.bgmUrl) && videoUrl) {
      // 下载成片 → (可选烧字幕) → (可选混 BGM) → 入内存 BlobStore → 返回临时 URL
      try {
        const staged = await stageFinalVideo({
          videoUrl,
          text: parsed.data.text,
          origin: req.nextUrl.origin,
          burnSubtitle,
          subtitleSegments,
          bgmUrl: rest.bgmUrl,
        });
        videoUrl = staged.url;
      } catch (e) {
        return NextResponse.json(
          {
            ok: true,
            taskId,
            videoUrl: done.videoUrl,
            warning: `后处理失败（${rest.bgmUrl ? "BGM 混音" : "字幕烧录"}）：${e instanceof Error ? e.message : "未知"}`,
          },
          { status: 200 }
        );
      }
    }
    return NextResponse.json({
      ok: true,
      taskId,
      videoUrl,
    });
  } catch (e) {
    if (e instanceof DuixError) {
      return NextResponse.json(
        { ok: false, error: e.message, code: e.code },
        { status: e.status && e.status >= 400 ? e.status : 502 }
      );
    }
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "合成失败" },
      { status: 500 }
    );
  }
}

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const parsed = PollSchema.safeParse({
      taskId: url.searchParams.get("taskId"),
    });
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: "taskId 必填" },
        { status: 400 }
      );
    }
    const status = await getAvatarStatus(parsed.data.taskId);
    const meta = avatarJobMeta().get(parsed.data.taskId);
    let warning = meta?.burnWarning;

    if (status.status === "done" && status.videoUrl && (meta?.burnSubtitle || meta?.bgmUrl)) {
      if (meta.burnedUrl) {
        status.videoUrl = meta.burnedUrl;
      } else {
        try {
          const staged = await stageFinalVideo({
            videoUrl: status.videoUrl,
            text: meta.text,
            origin: req.nextUrl.origin,
            burnSubtitle: meta.burnSubtitle,
            subtitleSegments: meta.subtitleSegments,
            bgmUrl: meta.bgmUrl,
          });
          meta.burnedUrl = staged.url;
          meta.burnWarning = undefined;
          status.videoUrl = staged.url;
          warning = undefined;
        } catch (e) {
          warning = `字幕烧录失败：${e instanceof Error ? e.message : "未知错误"}`;
          meta.burnWarning = warning;
        }
      }
    }

    return NextResponse.json({ ok: true, ...status, warning });
  } catch (e) {
    if (e instanceof DuixError) {
      return NextResponse.json(
        { ok: false, error: e.message },
        { status: e.status && e.status >= 400 ? e.status : 502 }
      );
    }
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "查询失败" },
      { status: 500 }
    );
  }
}

/**
 * 下载 mp4 → (可选烧字幕) → (可选混 BGM) → 入内存 BlobStore，返回 /api/stream/avatars/<id>
 * 整个流程不落盘到 public/avatars/
 */
async function stageFinalVideo(opts: {
  videoUrl: string;
  text: string;
  origin: string;
  burnSubtitle?: boolean;
  subtitleSegments?: SubtitleSegment[];
  bgmUrl?: string;
}): Promise<{ url: string }> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "final-"));
  const src = path.join(tmp, "src.mp4");
  const out = path.join(tmp, "out.mp4");
  try {
    const r = await fetch(new URL(opts.videoUrl, opts.origin).toString());
    if (!r.ok) throw new Error(`下载成片失败：${r.status}`);
    await fs.writeFile(src, Buffer.from(await r.arrayBuffer()));
    const duration = await probeMediaDurationSeconds(src).catch(() => undefined);

    // 1) 烧字幕（如有）
    if (opts.burnSubtitle) {
      if (opts.subtitleSegments?.length) {
        await burnSegmentsToVideo(src, opts.subtitleSegments, out, duration);
      } else {
        await burnTextToVideo(src, opts.text, out, duration);
      }
    }

    // 2) 混 BGM（如有）
    if (opts.bgmUrl) {
      const bgmPath = path.join(tmp, "bgm.mp3");
      const bgmRes = await fetch(new URL(opts.bgmUrl, opts.origin).toString());
      if (!bgmRes.ok) throw new Error(`下载 BGM 失败：${bgmRes.status}`);
      const bgmBuf = Buffer.from(await bgmRes.arrayBuffer());
      await fs.writeFile(bgmPath, bgmBuf);
      const mixOut = path.join(tmp, "mix.mp4");
      const baseInput = opts.burnSubtitle ? out : src;
      await mixBgmIntoVideo(baseInput, bgmPath, mixOut);
      // mixOut 作为最终入 BlobStore 的来源
      await fs.copyFile(mixOut, out).catch(async () => {
        // copyFile 在某些 fs 实现跨设备时会失败，fallback 到 read+write
        await fs.writeFile(out, await fs.readFile(mixOut));
      });
    }

    // 3) 没有任何后处理：直接把 src 写到 out
    if (!opts.burnSubtitle && !opts.bgmUrl) {
      await fs.copyFile(src, out);
    }

    const outBuf = await fs.readFile(out);
    return {
      url: stageBytesIntoBlobStore(
        new Uint8Array(outBuf.buffer, outBuf.byteOffset, outBuf.byteLength),
        "avatars",
        "video/mp4"
      ).url,
    };
  } finally {
    fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * 把 BGM 跟成片混音：
 *  - 视频流直接 copy（不重编码，省时间）
 *  - BGM 音量压到 25%，短于成片自动 loop，长于成片用 -shortest 截断
 *  - 输出统一 aac 编码
 */
function mixBgmIntoVideo(srcVideo: string, bgmAudio: string, outVideo: string): Promise<void> {
  return new Promise(async (resolve, reject) => {
    const which = process.platform === "win32" ? "where" : "which";
    const child0 = spawn(which, ["ffmpeg"]);
    let whichOut = "";
    child0.stdout.on("data", (b) => (whichOut += b.toString()));
    await new Promise<void>((res) => child0.on("close", () => res()));
    const ffmpeg = whichOut.split(/\r?\n/).find((s) => s.trim().endsWith("ffmpeg") || s.includes("ffmpeg")) || "ffmpeg";

    const esc = (s: string) => s.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'");
    const filter =
      `[1:a]volume=0.25,aloop=loop=-1:size=2e9[bgm];` +
      `[0:a][bgm]amix=inputs=2:duration=first:dropout_transition=0[aout]`;
    // 命令行参数路径只需把 \ 转 /，不要 escape 冒号（那是滤镜内的语义）
    const outPath = outVideo.replace(/\\/g, "/");

    const child = spawn(
      ffmpeg,
      [
        "-y",
        "-i", srcVideo,
        "-i", bgmAudio,
        "-filter_complex", filter,
        "-map", "0:v",
        "-map", "[aout]",
        "-c:v", "copy",
        "-c:a", "aac",
        "-b:a", "192k",
        "-shortest",
        outPath,
      ],
      { stdio: ["ignore", "ignore", "pipe"] }
    );
    let stderr = "";
    child.stderr.on("data", (b) => (stderr += b.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg 混 BGM 失败（exit ${code}）：\n${stderr.slice(-500)}`));
    });
  });
}
