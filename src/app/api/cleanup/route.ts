import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { cleanupServerFiles } from "@/lib/cleanup";
import { stats as blobStats } from "@/lib/blobStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  /** Python 端 douyin_videos/ 保留的最近文件数（默认 20） */
  keep: z.number().int().min(1).max(500).optional(),
});

/**
 * POST /api/cleanup
 * - 业务产物（视频 / 封面 / 成片）已切换为内存 BlobStore，无文件系统残留
 * - 仅清理 Python 端 douyin_videos/（解析时下载的原始 mp4 副本）
 * - 安全：拒绝越界路径；不存在目录静默跳过
 */
export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(json);
    const keep = parsed.success ? parsed.data.keep ?? 20 : 20;
    const report = await cleanupServerFiles({ keep });
    return NextResponse.json({
      ...report,
      // 顺手报告内存 BlobStore 当前用量
      memory: blobStats(),
    });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "清理失败",
      },
      { status: 500 }
    );
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    hint: "POST { keep?: 20 }",
    memory: blobStats(),
  });
}
