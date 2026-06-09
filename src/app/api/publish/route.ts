import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runPublish } from "@/lib/publish";
import { ensureLocalPublicOrRemoteFile } from "@/lib/serverFiles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  /** 成片文件 URL（来自 /avatars/xxx.mp4 或外部直链） */
  videoUrl: z.string().min(1),
  /** 可选封面（/covers/xxx.jpg 或 http 直链或绝对路径） */
  coverUrl: z.string().min(1).optional(),
  title: z.string().min(1).max(200),
  desc: z.string().max(2000).optional(),
  tags: z.array(z.string().max(30)).max(20).optional(),
  platforms: z
    .array(z.enum(["douyin", "xiaohongshu", "bilibili", "all"]))
    .optional(),
  /** 是否真实发布（必须配合 confirmPublish=true 才会真正按下发布按钮） */
  submit: z.boolean().optional(),
  confirmPublish: z.boolean().optional(),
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
    const data = parsed.data;
    // 安全闸门：没有显式 confirmPublish 一律 dry-run
    const submit = data.submit === true && data.confirmPublish === true;

    const videoFile = await ensureLocalPublicOrRemoteFile(data.videoUrl, {
      tempPrefix: "publish-",
      defaultName: "video.mp4",
      maxBytes: 500 * 1024 * 1024,
      allowedExtensions: [".mp4", ".mov", ".webm", ".m4v"],
    });
    const coverFile = data.coverUrl
      ? await ensureLocalPublicOrRemoteFile(data.coverUrl, {
          tempPrefix: "cover-",
          defaultName: "cover.jpg",
          maxBytes: 25 * 1024 * 1024,
          allowedExtensions: [".jpg", ".jpeg", ".png", ".webp"],
        })
      : undefined;
    let result;
    try {
      result = await runPublish({
        videoPath: videoFile.path,
        coverPath: coverFile?.path,
        title: data.title,
        desc: data.desc,
        tags: data.tags,
        platforms: data.platforms ?? ["all"],
        submit,
        confirmPublish: submit,
      });
    } finally {
      await Promise.all([videoFile.cleanup(), coverFile?.cleanup()]);
    }

    return NextResponse.json({
      ok: result.ok,
      mode: submit ? "submit" : "dry-run",
      summary: result.summary,
      raw: result.raw.slice(-2000),
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "发布失败" },
      { status: 500 }
    );
  }
}
