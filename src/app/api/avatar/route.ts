import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  submitAvatarTask,
  getAvatarStatus,
  waitAvatarDone,
  DuixError,
} from "@/lib/duix";
import { burnTextToVideo } from "@/lib/subtitle";
import { stageBytesIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SubmitSchema = z.object({
  /** 用户上传的真人出镜短视频 base64（10-20s，正面清晰口播） */
  videoBase64: z
    .string()
    .min(64, "请上传真人出镜短视频")
    .max(270 * 1024 * 1024),
  /** 改写后的口播文案（Duix 内置 TTS 合成配音） */
  text: z.string().min(1, "口播文案不能为空").max(2000),
  /** 是否在合成后自动烧录字幕到视频底部 */
  burnSubtitle: z.boolean().optional(),
  /** sync=true：等待任务完成一次性返回；否则返回 taskId，由前端轮询 */
  sync: z.boolean().optional(),
});

const PollSchema = z.object({
  taskId: z.string().min(1),
});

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
    return {
      videoBase64: buf.toString("base64"),
      text: String(form.get("text") || ""),
      burnSubtitle: form.get("burnSubtitle") === "true",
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
    const { sync, burnSubtitle, ...rest } = parsed.data;
    const { taskId } = await submitAvatarTask(rest);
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
    if (burnSubtitle && videoUrl) {
      // 下载成片 → 烧字幕 → 入内存 BlobStore → 返回临时 URL
      try {
        const staged = await burnAndStage(videoUrl, parsed.data.text);
        videoUrl = staged.url;
      } catch (e) {
        return NextResponse.json(
          {
            ok: true,
            taskId,
            videoUrl: done.videoUrl,
            warning: `字幕烧录失败：${e instanceof Error ? e.message : "未知"}`,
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
    return NextResponse.json({ ok: true, ...status });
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
 * 下载 mp4 → 烧录字幕 → 入内存 BlobStore，返回 /api/stream/avatars/<id>
 * 整个流程不落盘到 public/avatars/
 */
async function burnAndStage(
  videoUrl: string,
  text: string
): Promise<{ url: string }> {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "burn-"));
  const src = path.join(tmp, "src.mp4");
  const out = path.join(tmp, "out.mp4");
  try {
    const r = await fetch(videoUrl);
    if (!r.ok) throw new Error(`下载成片失败：${r.status}`);
    const buf = Buffer.from(await r.arrayBuffer());
    await fs.writeFile(src, buf);
    await burnTextToVideo(src, text, out);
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
