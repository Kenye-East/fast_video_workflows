import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { hfFetch } from "@/lib/hf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  text: z.string().min(1, "文案不能为空").max(2000, "文案过长"),
  referenceAudioBase64: z
    .string()
    .min(64, "参考音频样本过短或缺失")
    .max(20 * 1024 * 1024, "参考音频样本不能超过 20MB"),
  // 可选：采样率，默认 16000
  sampleRate: z.number().int().positive().optional(),
});

/**
 * 调用 CosyVoice 进行零样本声音克隆
 * - 通过 Hugging Face Inference API 推理 FunAudioLLM/CosyVoice-300M-SFT
 * - 实际生产建议使用自托管 inference endpoint 以获得更好效果与稳定性
 *
 * 真实环境建议：
 * 1) 自建 cosyvoice-inference 服务，POST /sft 接收 {ref_audio, text}；
 * 2) 或使用 HF Inference Endpoint 自定义推理。
 *
 * 本接口作为 MVP 抽象层，封装了：
 *  - 参数校验
 *  - 调用后端 TTS 服务（DUIX_AVATAR_URL 同源复用或专用 COSYVOICE_URL）
 *  - 返回音频 base64
 */
export async function POST(req: NextRequest) {
  try {
    const json = await req.json().catch(() => ({}));
    const parsed = BodySchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues[0]?.message ?? "参数错误" },
        { status: 400 }
      );
    }

    const { text, referenceAudioBase64, sampleRate = 16000 } = parsed.data;
    const base = (
      process.env.COSYVOICE_URL || process.env.DUIX_AVATAR_URL || ""
    ).replace(/\/$/, "");

    // 通道 1：自托管 CosyVoice 服务
    if (base) {
      try {
        const res = await fetch(`${base}/api/tts/clone`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            ref_audio_base64: referenceAudioBase64,
            sample_rate: sampleRate,
          }),
        });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          return NextResponse.json({
            ok: true,
            audioBase64: buf.toString("base64"),
            mime: res.headers.get("content-type") || "audio/wav",
          });
        }
        // 自托管失败 → 走通道 2
      } catch {
        // ignore & fallback
      }
    }

    // 通道 2：HF 公共 Inference（无克隆能力时降级为通用 TTS）
    try {
      const buf = (await hfFetch<ArrayBuffer>({
        model: "facebook/mms-tts-zh",
        body: { inputs: text },
        chat: false,
      })) as ArrayBuffer;
      return NextResponse.json({
        ok: true,
        audioBase64: Buffer.from(buf).toString("base64"),
        mime: "audio/flac",
        warning: "公共模型不支持声音克隆，已使用通用 TTS 兜底",
      });
    } catch (e) {
      return NextResponse.json(
        {
          ok: false,
          error:
            "声音克隆需要自托管 CosyVoice 服务（配置 COSYVOICE_URL）。当前公共通道仅提供通用 TTS，且调用失败：" +
            (e instanceof Error ? e.message : "未知错误"),
        },
        { status: 502 }
      );
    }
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "TTS 失败" },
      { status: 500 }
    );
  }
}
