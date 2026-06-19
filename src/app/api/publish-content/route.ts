import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { senseNovaChat } from "@/lib/sensenova";
import { REWRITE_MODEL } from "@/lib/hf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * 多平台发布文案生成器（独立于改写）
 * - 入参：原创文案 (originalText, 可选) + 可选改写结果 (rewritten) + 可选当前面板上的 title/desc/tags + 目标平台
 * - 出参：单独面向多平台分发的 title / desc / tags
 * - 关键点：与 /api/rewrite 解耦 —— 不再把改写文案截取当正文
 */
const BodySchema = z.object({
  originalText: z.string().max(8000).optional(),
  rewritten: z.string().max(8000).optional(),
  coverText: z.string().max(40).optional(),
  /** 当前面板上已有的标题/正文/标签（用于保留用户偏好、避免重复） */
  currentTitle: z.string().max(200).optional(),
  currentDesc: z.string().max(2000).optional(),
  currentTags: z.array(z.string().max(20)).max(20).optional(),
  /** 目标平台（默认三个全选） */
  platforms: z
    .array(z.enum(["douyin", "xiaohongshu", "bilibili"]))
    .min(1)
    .optional(),
});

export type PublishContentResult = {
  title: string;
  desc: string;
  tags: string[];
};

const PLATFORM_HINT: Record<string, string> = {
  douyin: "抖音：标题 15~22 字、反差/钩子/数字；正文 60~150 字、口语化、分段、空行引导评论；标签 4~6 个，混合热点词 + 长尾词。",
  xiaohongshu: "小红书：标题 ≤ 20 字，emoji + 关键词 + 强情绪；正文 150~400 字，分点、emoji、#话题 自然穿插；标签 6~8 个，混人群/场景/痛点。",
  bilibili: "B 站：标题 ≤ 30 字，可带「干货/盘点/吐槽」前缀；正文 100~300 字，交代看点/章节/求一键三连；标签 4~6 个，垂直圈层词。",
};

const SYSTEM_PROMPT = `你是一名多平台短视频运营专家，专注于根据「原创口播文案 + 改写后文案」生成可直接发布的标题/正文/标签。

【平台调性】
- 抖音 (douyin): ${PLATFORM_HINT.douyin}
- 小红书 (xiaohongshu): ${PLATFORM_HINT.xiaohongshu}
- B 站 (bilibili): ${PLATFORM_HINT.bilibili}

【输入】
- 原创口播文案（原视频作者写的）
- 改写后文案（如有，未改写则为空）
- 封面艺术字（如有）
- 当前面板上已有的标题/正文/标签（如有，参考并避免重复表达，但优先重写得到更高质量的版本）
- 目标平台列表

【硬性要求 — 输出格式】
- 严禁任何解释、前缀、后缀、Markdown 代码块、注释
- 只能输出**单个 JSON 对象**（用 ASCII 双引号），字段：
  {
    "title":   "成品标题，30 字以内",
    "desc":    "正文，<= 400 字，可含 emoji / 换行",
    "tags":    ["标签1","标签2", ...]   // 3~8 个，<= 12 字/个，不带 #
  }
- 必须**通用**地适合所有目标平台：兼顾短标题（抖音）和带 emoji（小红书）的表达
- 标题要能引发点击，但不夸大、不标题党
- 正文不复读口播全文，要做钩子 + 留悬念 + 引导互动
- 标签覆盖：人群 / 场景 / 品类 / 情绪 / 平台热点`;

function coerceString(v: unknown, max = 200): string {
  if (typeof v !== "string") return "";
  return v.replace(/\s+/g, " ").trim().slice(0, max);
}

function coerceTags(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((x) =>
        String(x)
          .trim()
          .replace(/^#/, "")
          .slice(0, 12)
      )
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

function extractJson(text: string): unknown | null {
  let s = text.trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.parse(s);
  } catch {
    const a = s.indexOf("{");
    const b = s.lastIndexOf("}");
    if (a >= 0 && b > a) {
      const sub = s.slice(a, b + 1);
      try {
        return JSON.parse(sub);
      } catch {
        const cleaned = sub.replace(/,\s*([\]}])/g, "$1");
        try {
          return JSON.parse(cleaned);
        } catch {
          return null;
        }
      }
    }
    return null;
  }
}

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
    const {
      originalText,
      rewritten,
      coverText,
      currentTitle,
      currentDesc,
      currentTags,
      platforms,
    } = parsed.data;
    const targetPlatforms = platforms ?? ["douyin", "xiaohongshu", "bilibili"];

    const lines: string[] = [];
    if (originalText) {
      lines.push("【原创口播文案】");
      lines.push(originalText);
    }
    if (rewritten) {
      lines.push("\n【改写后文案】");
      lines.push(rewritten);
    }
    if (coverText) {
      lines.push(`\n【封面艺术字】${coverText}`);
    }
    if (currentTitle || currentDesc || (currentTags && currentTags.length)) {
      lines.push("\n【当前面板已有内容】（参考并避免重复表达）");
      if (currentTitle) lines.push(`- 标题：${currentTitle}`);
      if (currentDesc) lines.push(`- 正文：${currentDesc}`);
      if (currentTags?.length) lines.push(`- 标签：${currentTags.join("、")}`);
    }
    // 没有任何素材时给模型一个兜底主题方向（让 AI 自主决定话题/角度）
    if (
      !originalText &&
      !rewritten &&
      !coverText &&
      !currentTitle &&
      !currentDesc &&
      !(currentTags && currentTags.length)
    ) {
      lines.push(
        "\n【主题方向】用户尚未提供任何素材。请根据目标平台调性，自主创作一条具备传播力的话题/选题（例如热点观点、行业观察、实用技巧、争议话题均可），输出对应 title / desc / tags。"
      );
    }
    lines.push(`\n【目标平台】${targetPlatforms.join(" / ")}`);
    lines.push("\n请按系统约定的 JSON 格式输出：");

    const raw = await senseNovaChat({
      model: REWRITE_MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: lines.join("\n") },
      ],
      maxTokens: 1200,
      temperature: 0.85,
    });

    const parsedJson = extractJson(raw);
    const o =
      parsedJson && typeof parsedJson === "object" && !Array.isArray(parsedJson)
        ? (parsedJson as Record<string, unknown>)
        : null;
    if (!o) {
      return NextResponse.json(
        { ok: false, error: "模型未返回有效 JSON" },
        { status: 502 }
      );
    }

    const result: PublishContentResult = {
      title: coerceString(o.title, 60),
      desc: coerceString(o.desc, 500),
      tags: coerceTags(o.tags),
    };
    if (!result.title && !result.desc) {
      return NextResponse.json(
        { ok: false, error: "模型未生成正文/标题" },
        { status: 502 }
      );
    }
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "生成发布内容失败",
      },
      { status: 500 }
    );
  }
}
