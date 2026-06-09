import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { senseNovaChat } from "@/lib/sensenova";
import { REWRITE_MODEL, STYLE_PROMPTS } from "@/lib/hf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BodySchema = z.object({
  originalText: z.string().min(2, "原文案过短").max(8000, "原文案过长"),
  style: z.enum(["colloquial", "drygoods", "empathy", "hook"]).optional(),
  /** 可选上下文：原视频标题/作者，便于模型拟题 */
  context: z
    .object({
      title: z.string().optional(),
      author: z.string().optional(),
    })
    .optional(),
});

/**
 * 系统提示：要求模型以**严格 JSON** 形式输出。
 * - 失败兜底：解析不出 JSON 时，老接口仍能拿到 rewritten 字符串
 */
const SYSTEM_PROMPT = `你是一名顶级的抖音口播文案爆款改写专家，同时兼任内容运营。

任务：用户提供一段原始口播文案，你需要：
1) 保留原文案的整体结构、关键信息、逻辑层次与节奏感，进行深度同义原创改写，输出一份全新的、可直接照念的口播文案；
2) 同步给出可直接用于多平台分发的运营信息（封面文字 / 标题 / 正文 / 标签）。

【硬性要求 — 输出格式】
- 严禁任何解释、前缀、后缀、Markdown 代码块、注释；
- 只能输出**单个 JSON 对象**（用 ASCII 双引号），字段如下：
  {
    "rewritten": "改写后的口播文案，纯文本",
    "coverText": "封面艺术字，≤ 18 字，强钩子、有画面感",
    "title":     "成品标题，≤ 30 字",
    "desc":      "正文/简介，≤ 200 字，可加 emoji",
    "tags":      ["标签1","标签2","标签3"]   // 3~6 个，≤ 12 字/个，不带 #
  }
- rewritten 严禁逐字翻译，必须重新组织语言、句式、节奏；保留原视频的语气、人设、情绪；
- 自然口语化、有网感，符合抖音用户的阅读习惯；
- coverText 必须是短语而非完整句子，避免逗号句号；
- tags 优先覆盖人群 / 场景 / 品类 / 情绪维度。`;

export type RewriteResult = {
  rewritten: string;
  coverText: string;
  title: string;
  desc: string;
  tags: string[];
};

/** 从模型输出里抠 JSON；兼容 ```json ``` 围栏、尾部多余逗号、混入前后空白等。 */
function extractJson(text: string): unknown | null {
  // 1) 去掉 Markdown 围栏
  let s = text.trim();
  s = s.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  // 2) 直接 parse
  try {
    return JSON.parse(s);
  } catch {
    // 3) 在文本中找首个 { 到最后一个 } 的子串
    const a = s.indexOf("{");
    const b = s.lastIndexOf("}");
    if (a >= 0 && b > a) {
      const sub = s.slice(a, b + 1);
      try {
        return JSON.parse(sub);
      } catch {
        // 4) 把非法尾逗号清掉再试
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
  if (typeof v === "string") {
    return v
      .split(/[,，\s]+/)
      .map((s) => s.trim().replace(/^#/, ""))
      .filter(Boolean)
      .slice(0, 8);
  }
  return [];
}

/** 把模型原始输出 / 已解析对象 → 标准 RewriteResult，缺字段兜底 */
function normalize(
  raw: string,
  parsed: unknown
): RewriteResult | null {
  // 路径 A：parsed 已是对象
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const o = parsed as Record<string, unknown>;
    const rewritten = coerceString(o.rewritten ?? o.script ?? o.text, 4000);
    if (!rewritten) return null;
    return {
      rewritten,
      coverText: coerceString(o.coverText ?? o.cover ?? "", 30) ||
        rewritten.slice(0, 18).replace(/[，。！？,.\!?]/g, ""),
      title: coerceString(o.title ?? "", 60) || rewritten.slice(0, 30),
      desc: coerceString(o.desc ?? o.description ?? "", 400),
      tags: coerceTags(o.tags),
    };
  }
  // 路径 B：纯文本（模型没配合 JSON），只取 rewritten
  const rewritten = raw.trim();
  if (!rewritten) return null;
  return {
    rewritten,
    coverText: rewritten.slice(0, 18).replace(/[，。！？,.\!?]/g, ""),
    title: rewritten.slice(0, 30),
    desc: "",
    tags: [],
  };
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
    const style = parsed.data.style ?? "colloquial";
    const ctx = parsed.data.context;
    const ctxLine = ctx?.title
      ? `\n\n【原视频信息】标题：${ctx.title}${ctx?.author ? `｜作者：${ctx.author}` : ""}`
      : "";
    const userPrompt = `${STYLE_PROMPTS[style]}${ctxLine}\n\n【原始口播文案】\n${parsed.data.originalText}\n\n请按系统约定的 JSON 格式输出：`;

    const raw = await senseNovaChat({
      model: REWRITE_MODEL,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userPrompt },
      ],
      maxTokens: 2000,
      temperature: 0.85,
    });

    const parsedJson = extractJson(raw);
    const normalized = normalize(raw, parsedJson);
    if (!normalized) {
      return NextResponse.json(
        { ok: false, error: "模型未返回有效内容" },
        { status: 502 }
      );
    }

    return NextResponse.json({ ok: true, ...normalized });
  } catch (e) {
    return NextResponse.json(
      {
        ok: false,
        error: e instanceof Error ? e.message : "改写失败",
      },
      { status: 500 }
    );
  }
}
