import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { ensureLocalPublicOrRemoteFile } from "@/lib/serverFiles";
import {
  isTranscribeFetchFailure,
  transcribeModelName,
  transcribeVideoFile,
} from "@/lib/serverTranscribe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const Schema = z.object({
  videoUrl: z.string().min(1),
});

export async function POST(req: NextRequest) {
  let videoFile: Awaited<ReturnType<typeof ensureLocalPublicOrRemoteFile>> | null =
    null;
  try {
    const json = await req.json().catch(() => ({}));
    const parsed = Schema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "参数错误" },
        { status: 400 }
      );
    }

    videoFile = await ensureLocalPublicOrRemoteFile(parsed.data.videoUrl, {
      tempPrefix: "transcribe-",
      defaultName: "video.mp4",
      maxBytes: 300 * 1024 * 1024,
      allowedExtensions: [".mp4", ".mov", ".webm", ".m4v"],
      timeoutMs: 60_000,
    });

    const text = await transcribeVideoFile(videoFile.path);
    if (!text) {
      return NextResponse.json(
        { ok: false, error: "未识别到有效口播内容" },
        { status: 422 }
      );
    }

    return NextResponse.json({ ok: true, text });
  } catch (error) {
    const message = isTranscribeFetchFailure(error)
      ? `转写资源下载失败，请检查服务器网络或预先缓存 ${transcribeModelName()}`
      : error instanceof Error
        ? error.message
        : "转写失败";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  } finally {
    await videoFile?.cleanup().catch(() => {});
  }
}
