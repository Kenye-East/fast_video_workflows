/**
 * 广电运通 SenseNova（OpenAI 兼容）大模型客户端
 * - 走 OpenAI Node SDK 的 chat.completions 接口
 * - 模型: deepseek-v4-flash（OpenAI 兼容）
 * - 国内网络稳定，无需代理
 */

import OpenAI from "openai";

const DEFAULT_BASE_URL = "https://token.sensenova.cn/v1";
const DEFAULT_MODEL = "deepseek-v4-flash";

let _client: OpenAI | null = null;

function getClient(): OpenAI | null {
  const apiKey = process.env.SENSENOVA_API_KEY;
  if (!apiKey) return null;
  if (_client) return _client;
  const baseURL = (process.env.SENSENOVA_BASE_URL || DEFAULT_BASE_URL).replace(
    /\/$/,
    ""
  );
  _client = new OpenAI({ apiKey, baseURL });
  return _client;
}

export class SenseNovaError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "SenseNovaError";
    this.status = status;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ChatOptions = {
  model?: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  maxRetries?: number;
};

/**
 * 通用 chat 调用；失败可触发指数退避
 */
export async function senseNovaChat({
  model = DEFAULT_MODEL,
  messages,
  maxTokens = 1500,
  temperature = 0.85,
  maxRetries = 2,
}: ChatOptions): Promise<string> {
  const client = getClient();
  if (!client) {
    throw new SenseNovaError("缺少 SENSENOVA_API_KEY 环境变量");
  }
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const resp = await client.chat.completions.create({
        model,
        messages,
        max_tokens: maxTokens,
        temperature,
      });
      const content = resp.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new SenseNovaError("SenseNova 返回内容为空");
      }
      return content;
    } catch (e: unknown) {
      lastError = e;
      const status =
        typeof e === "object" && e && "status" in e
          ? Number((e as { status?: number }).status)
          : undefined;
      // 429/5xx 走退避
      if ((status === 429 || (status && status >= 500)) && attempt < maxRetries) {
        await sleep(Math.pow(2, attempt) * 1000); // 1s, 2s
        continue;
      }
      if (e instanceof SenseNovaError) throw e;
      throw new SenseNovaError(
        `SenseNova 调用失败${status ? ` ${status}` : ""}：${
          e instanceof Error ? e.message : "未知错误"
        }`,
        status
      );
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new SenseNovaError("SenseNova 调用失败：未知错误");
}
