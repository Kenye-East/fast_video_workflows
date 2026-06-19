import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { synthesizeAvatarAudio, DuixError } from "@/lib/duix";
import { stageBytesIntoBlobStore } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AudioSchema = z
  .object({
    videoBase64: z.string().min(64).max(270 * 1024 * 1024).optional(),
    text: z.string().min(2, "口播文案太短").max(2000),
    referenceText: z.string().max(4000).optional(),
    referenceAudioBase64: z.string().max(30 * 1024 * 1024).optional(),
  })
  .refine((data) => data.referenceAudioBase64 || data.videoBase64, {
    message: "请提供音色样本，或上传一段可提取原声的视频",
  });

async function readBody(req: NextRequest): Promise<unknown> {
  const contentType = req.headers.get("content-type") || "";
  if (contentType.includes("multipart/form-data")) {
    const form = await req.formData();
    const video = form.get("video");
    const referenceAudio = form.get("referenceAudio");
    let videoBase64: string | undefined;
    let referenceAudioBase64: string | undefined;

    if (video instanceof File && video.size > 0) {
      if (!video.type.startsWith("video/")) {
        throw new Error("请上传视频文件");
      }
      if (video.size > 200 * 1024 * 1024) {
        throw new Error("视频不能超过 200MB");
      }
      videoBase64 = Buffer.from(await video.arrayBuffer()).toString("base64");
    }

    if (referenceAudio instanceof File && referenceAudio.size > 0) {
      if (
        !referenceAudio.type.startsWith("audio/") &&
        !/\.(wav|mp3|m4a|aac|flac)$/i.test(referenceAudio.name)
      ) {
        throw new Error("请上传音频格式的音色样本");
      }
      if (referenceAudio.size > 20 * 1024 * 1024) {
        throw new Error("音色样本不能超过 20MB");
      }
      referenceAudioBase64 = Buffer.from(await referenceAudio.arrayBuffer()).toString("base64");
    }

    return {
      videoBase64,
      text: String(form.get("text") || ""),
      referenceText: String(form.get("referenceText") || ""),
      referenceAudioBase64,
    };
  }
  return req.json().catch(() => ({}));
}

export async function POST(req: NextRequest) {
  try {
    const parsed = AudioSchema.safeParse(await readBody(req));
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "参数错误" },
        { status: 400 }
      );
    }

    const result = await synthesizeAvatarAudio(parsed.data);
    const staged = stageBytesIntoBlobStore(
      new Uint8Array(result.audio.buffer, result.audio.byteOffset, result.audio.byteLength),
      "avatars",
      "audio/wav",
      { taskId: result.taskId, kind: "avatar-audio", duration: result.duration }
    );

    const warning =
      result.duration < 2
        ? `生成音频只有 ${result.duration.toFixed(2)} 秒，太短，Duix 可能会失败。请加长文案后重新生成。`
        : undefined;

    return NextResponse.json({
      ok: true,
      audioUrl: staged.url,
      duration: result.duration,
      warning,
    });
  } catch (e) {
    if (e instanceof DuixError) {
      return NextResponse.json(
        { ok: false, error: e.message, code: e.code },
        { status: e.status && e.status >= 400 ? e.status : 502 }
      );
    }
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "音频生成失败" },
      { status: 500 }
    );
  }
}
