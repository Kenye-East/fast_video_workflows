import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import { stageFileIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TEST_VIDEO_PATH = path.join(process.cwd(), "douyin_videos", "transcribe_test.mp4");

export async function POST() {
  if (process.env.NODE_ENV !== "development") {
    return NextResponse.json({ ok: false, error: "仅开发环境可用" }, { status: 403 });
  }
  try {
    await fs.access(TEST_VIDEO_PATH);
  } catch {
    return NextResponse.json(
      { ok: false, error: `测试视频不存在：${TEST_VIDEO_PATH}` },
      { status: 404 }
    );
  }
  const staged = await stageFileIntoBlobStore(TEST_VIDEO_PATH, "imports", "video/mp4");
  return NextResponse.json({
    ok: true,
    videoUrl: staged.url,
    title: "transcribe_test（本地测试视频）",
    author: "dev",
    duration: 31.6,
  });
}
