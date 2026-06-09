import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import fs from "node:fs/promises";
import path from "node:path";
import { generateCover, COVER_STYLES } from "@/lib/cover";
import { ensureLocalPublicOrRemoteFile, stageBytesIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Schema = z.object({
  /** 视频源（/api/stream/avatars/<id> 或 http 直链或绝对路径） */
  videoUrl: z.string().min(1),
  /** 封面文字 */
  text: z.string().min(1).max(40),
  /** 指定风格；不传则随机 */
  styleId: z
    .enum(COVER_STYLES.map((s) => s.id) as [string, ...string[]])
    .optional(),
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
    const { videoUrl, text, styleId } = parsed.data;
    const videoFile = await ensureLocalPublicOrRemoteFile(videoUrl, {
      tempPrefix: "cover-",
      defaultName: "video.mp4",
      maxBytes: 300 * 1024 * 1024,
      allowedExtensions: [".mp4", ".mov", ".webm", ".m4v"],
    });
    // 临时输出路径（系统 tmp），不入 public
    const tmpOut = path.join(videoFile.path, "..", `cover-${Date.now()}.jpg`);
    let meta: { styleId: string; styleName: string };
    let outBytes: Uint8Array;
    try {
      meta = await generateCover(videoFile.path, text, tmpOut, styleId);
      const buf = await fs.readFile(tmpOut);
      outBytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } finally {
      await videoFile.cleanup();
      await fs.unlink(tmpOut).catch(() => {});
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
    styles: COVER_STYLES.map((s) => ({ id: s.id, name: s.name })),
  });
}
