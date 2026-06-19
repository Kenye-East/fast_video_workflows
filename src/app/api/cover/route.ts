import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import {
  generateCover,
  COVER_STYLES,
  type CoverAspect,
} from "@/lib/cover";
import { ensureLocalPublicOrRemoteFile, stageBytesIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.object({
  /** 视频源（/api/stream/avatars/<id> 或 http 直链或绝对路径）；横版/竖版可不传 */
  videoUrl: z.string().min(1).optional(),
  /** 封面文字 */
  text: z.string().min(1).max(40),
  /** 指定风格；不传则随机 */
  styleId: z
    .enum(COVER_STYLES.map((s) => s.id) as [string, ...string[]])
    .optional(),
  aspect: z.enum(["auto", "4:3", "3:4"]).default("auto"),
});

export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => ({}));
    const parsed = Schema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "参数错误" },
        { status: 400 }
      );
    }
    const { videoUrl, text, styleId, aspect } = parsed.data;
    // auto 模式必须抽帧，必须有 videoUrl；4:3/3:4 可无视频（黑底合成）
    if (aspect === "auto" && !videoUrl) {
      return NextResponse.json(
        { ok: false, error: "自动模式需要数字人成片，请先合成或选择 4:3 / 3:4" },
        { status: 400 }
      );
    }
    // 临时输出路径（系统 tmp），不入 public
    const tmpOut = path.join(
      os.tmpdir(),
      `cover-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.jpg`
    );
    let meta: {
      styleId: string;
      styleName: string;
      aspect: Exclude<CoverAspect, "auto">;
      width: number;
      height: number;
    };
    let outBytes: Uint8Array;
    let videoCleanup: (() => Promise<void>) | null = null;
    try {
      // 仅在提供 videoUrl 时下拉到本地（auto 必传，4:3/3:4 可选）
      let videoPath: string | undefined;
      if (videoUrl) {
        const videoFile = await ensureLocalPublicOrRemoteFile(videoUrl, {
          tempPrefix: "cover-",
          defaultName: "video.mp4",
          maxBytes: 300 * 1024 * 1024,
          allowedExtensions: [".mp4", ".mov", ".webm", ".m4v"],
        });
        videoPath = videoFile.path;
        videoCleanup = videoFile.cleanup;
      }
      meta = await generateCover(
        videoPath,
        text,
        tmpOut,
        styleId,
        aspect
      );
      const buf = await fs.readFile(tmpOut);
      outBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } finally {
      await fs.unlink(tmpOut).catch(() => {});
      if (videoCleanup) await videoCleanup();
    }
    const coverUrl = stageBytesIntoBlobStore(
      outBytes,
      "covers",
      "image/jpeg",
      { styleId: meta.styleId }
    ).url;
    return NextResponse.json({
      ok: true,
      coverUrl,
      styleId: meta.styleId,
      styleName: meta.styleName,
      aspect: meta.aspect,
      width: meta.width,
      height: meta.height,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "生成封面失败" },
      { status: 500 }
    );
  }
}

export async function GET() {
  // 返回可选风格列表，方便前端展示
  return NextResponse.json({
    ok: true,
    styles: COVER_STYLES.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
    })),
  });
}
