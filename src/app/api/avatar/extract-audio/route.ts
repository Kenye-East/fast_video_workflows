import { NextRequest, NextResponse } from "next/server";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { extractAudioWav, probeMediaDurationSeconds } from "@/lib/audioExtract";
import { stageFileIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function readVideo(req: NextRequest): Promise<Buffer> {
  const contentType = req.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    throw new Error("请使用 multipart/form-data 上传视频");
  }
  const form = await req.formData();
  const video = form.get("video");
  if (!(video instanceof File)) {
    throw new Error("请上传视频文件");
  }
  if (!video.type.startsWith("video/")) {
    throw new Error("请上传视频文件");
  }
  if (video.size > 200 * 1024 * 1024) {
    throw new Error("视频不能超过 200MB");
  }
  return Buffer.from(await video.arrayBuffer());
}

export async function POST(req: NextRequest) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), "avatar-extract-"));
  const videoPath = path.join(tmp, "source.mp4");
  const audioPath = path.join(tmp, "audio.wav");
  try {
    const video = await readVideo(req);
    await fs.writeFile(videoPath, video);
    await extractAudioWav(videoPath, {
      outPath: audioPath,
      sampleRate: 24000,
      channels: 1,
    });
    const duration = await probeMediaDurationSeconds(audioPath);
    const staged = await stageFileIntoBlobStore(audioPath, "avatars", "audio/wav", {
      kind: "extracted-audio",
      duration,
    });
    return NextResponse.json({
      ok: true,
      audioUrl: staged.url,
      duration,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "音频提取失败" },
      { status: 500 }
    );
  } finally {
    await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}
