import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseDouyin, DouyinError } from "@/lib/douyin";
import {
  stageFileIntoBlobStore,
  stageRemoteUrlIntoBlobStore,
} from "@/lib/serverFiles";
import { extractDouyinUrl } from "@/lib/shareUrl";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  /** 允许直接贴整段分享文本，接口侧再抽 URL */
  url: z.string().min(8, "链接过短"),
});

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

    // 从混合文本（emoji / 中文 / 时间戳 / 短链 / 后缀引导语）中抽 URL
    const extracted = extractDouyinUrl(parsed.data.url);
    if (!extracted) {
      return NextResponse.json(
        {
          ok: false,
          error: "未能从内容中识别到有效的抖音分享链接，请粘贴完整短链或长链",
          code: "NO_URL_FOUND",
        },
        { status: 400 }
      );
    }
    const shareUrl = extracted.url;

    const meta = await parseDouyin(shareUrl);

    // 视频入内存 BlobStore —— 不落盘到 public/，前端只播放同源 stream。
    let videoUrl: string | undefined;
    if (meta.localPath) {
      try {
        const staged = await stageFileIntoBlobStore(
          meta.localPath,
          "imports",
          "video/mp4"
        );
        videoUrl = staged.url;
      } catch {
        // 读盘失败时回退到原始直链（可能被抖音防盗链拦截，但至少不丢元数据）
        videoUrl = undefined;
      }
    }
    if (!videoUrl) {
      const staged = await stageRemoteUrlIntoBlobStore(meta.videoUrl, {
        folder: "imports",
        fallbackMime: "video/mp4",
        maxBytes: 500 * 1024 * 1024,
        timeoutMs: 90_000,
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36",
          Referer: "https://www.douyin.com/",
        },
        meta: { source: "douyin-remote" },
      });
      videoUrl = staged.url;
    }

    // 封面：fetch 原始 cover 字节入 BlobStore
    let coverUrl: string | undefined;
    if (meta.cover) {
      try {
        const res = await fetch(meta.cover, { cache: "no-store" });
        if (res.ok) {
          const ab = await res.arrayBuffer();
          const { stageBytesIntoBlobStore } = await import(
            "@/lib/serverFiles"
          );
          coverUrl = stageBytesIntoBlobStore(
            new Uint8Array(ab),
            "covers",
            res.headers.get("content-type") || "image/jpeg"
          ).url;
        }
      } catch {
        coverUrl = undefined;
      }
    }

    return NextResponse.json({
      ok: true,
      videoUrl,
      sourceVideoUrl: meta.videoUrl,
      coverUrl,
      title: meta.title,
      author: meta.author,
      duration: meta.duration,
    });
  } catch (e) {
    if (e instanceof DouyinError) {
      return NextResponse.json(
        { ok: false, error: e.message, code: e.code },
        { status: 422 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "解析失败",
      },
      { status: 500 }
    );
  }
}
