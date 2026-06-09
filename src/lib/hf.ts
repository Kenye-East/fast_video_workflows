/**
 * Hugging Face Inference API 统一封装
 * - 统一 headers / 错误处理
 * - 指数退避（1s / 3s / 9s）处理 429 / 503
 * - 兼容 chat completion 与 inference 两种调用形态
 * - 主要被 TTS 公共通道兜底使用
 */

const HF_BASE = "https://api-inference.huggingface.co";

export type HfFetchOptions = {
  model: string;
  body: unknown;
  signal?: AbortSignal;
  /** 是否走 router.huggingface.co 的 OpenAI 兼容 chat 接口（推荐） */
  chat?: boolean;
  maxRetries?: number;
};

export class HfError extends Error {
  status: number;
  body?: string;
  constructor(message: string, status: number, body?: string) {
    super(message);
    this.name = "HfError";
    this.status = status;
    this.body = body;
  }
}

function getToken(): string | undefined {
  return process.env.HF_TOKEN || process.env.HUGGINGFACE_TOKEN;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function hfFetch<T = unknown>({
  model,
  body,
  signal,
  chat = true,
  maxRetries = 3,
}: HfFetchOptions): Promise<T> {
  const token = getToken();
  const url = chat
    ? "https://router.huggingface.co/v1/chat/completions"
    : `${HF_BASE}/models/${encodeURIComponent(model)}`;

  const payload = chat
    ? {
        model,
        messages: (body as { messages?: unknown[] }).messages ?? [],
        ...((body as Record<string, unknown>)?.max_tokens
          ? { max_tokens: (body as Record<string, unknown>).max_tokens }
          : {}),
        ...((body as Record<string, unknown>)?.temperature !== undefined
          ? {
              temperature: (body as Record<string, unknown>).temperature,
            }
          : {}),
      }
    : body;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
        signal,
        cache: "no-store",
      });

      if (res.status === 429 || res.status === 503) {
        const delay = Math.pow(3, attempt) * 1000;
        if (attempt < maxRetries) {
          await sleep(delay);
          continue;
        }
        const text = await res.text().catch(() => "");
        throw new HfError(
          "HF 公共接口限流，请稍后重试",
          res.status,
          text.slice(0, 500)
        );
      }

      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new HfError(
          `HF 调用失败 ${res.status}: ${text.slice(0, 200)}`,
          res.status,
          text
        );
      }

      const ct = res.headers.get("content-type") || "";
      if (ct.includes("application/json")) {
        return (await res.json()) as T;
      }
      return (await res.arrayBuffer()) as unknown as T;
    } catch (e) {
      lastError = e;
      if (e instanceof HfError && e.status !== 429 && e.status !== 503) {
        throw e;
      }
      if (attempt >= maxRetries) break;
      const delay = Math.pow(3, attempt) * 1000;
      await sleep(delay);
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error("HF 调用失败：未知错误");
}

/**
 * 风格 prompt 模板（文案仿写系统/用户提示词共用）
 */
export const STYLE_PROMPTS: Record<string, string> = {
  colloquial:
    "保持原视频的口播语气，自然口语化、有节奏感，像真人面对镜头聊天。",
  drygoods: "强逻辑、强干货、要点清晰，适合知识/教程类口播。",
  empathy: "强共情、第一人称故事感、带动情绪，适合情感/励志类口播。",
  hook: "开头 3 秒制造钩子/冲突，反转/悬念，适合种草/带货类口播。",
};

export const REWRITE_MODEL = "deepseek-v4-flash";
