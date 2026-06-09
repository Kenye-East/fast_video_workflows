import { NextRequest, NextResponse } from "next/server";
import { getBlob } from "@/lib/blobStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/stream/[folder]/[id]
 * - 从内存 BlobStore 取二进制流式返回
 * - 任何时刻进程重启或 TTL 到期，对应 id 立即 404
 * - 不写盘、不缓存（no-store）
 */
export async function GET(
  _req: NextRequest,
  ctx: { params: Promise<{ folder: string; id: string }> }
) {
  const { folder, id } = await ctx.params;
  if (!["imports", "avatars", "covers"].includes(folder)) {
    return new NextResponse("Forbidden folder", { status: 404 });
  }
  const entry = getBlob(folder, id);
  if (!entry) {
    return new NextResponse("Not Found or Expired", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  }
  return new NextResponse(new Blob([entry.bytes]), {
    status: 200,
    headers: {
      "Content-Type": entry.mime,
      "Content-Length": String(entry.size),
      "Cache-Control": "no-store, private",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
