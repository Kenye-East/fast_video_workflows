/**
 * Duix-Avatar 数字人引擎调用封装
 * - 流程（基于真实 Duix API）：上传真人视频 → 训练视觉/声音模型 → 文本驱动合成
 * - 简化通道：直接 POST 视频+文本，让服务端一次性合成
 * - 提交任务 → 轮询状态 → 返回带声音的 mp4 直链
 *
 * 约定接口（自建 wrapper 适配 Duix-Avatar）：
 *   POST /api/avatar/submit  body: { video: base64, text?, cover? }
 *   -> { task_id }
 *   GET  /api/avatar/status?task_id=xxx
 *   -> { status, video_url, error }
 */

const DUIX_BASE = () =>
  (process.env.DUIX_AVATAR_URL || "http://localhost:9000").replace(/\/$/, "");

export class DuixError extends Error {
  status?: number;
  code?: string;
  constructor(message: string, status?: number, code?: string) {
    super(message);
    this.name = "DuixError";
    this.status = status;
    this.code = code;
  }
}

export type DuixSubmitRes = {
  taskId: string;
};

export type DuixStatusRes = {
  status: "pending" | "processing" | "done" | "failed";
  videoUrl?: string;
  error?: string;
};

async function duixFetch<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number }
): Promise<T> {
  const ctrl = new AbortController();
  const timeout = setTimeout(
    () => ctrl.abort(),
    init?.timeoutMs ?? 30_000
  );
  try {
    const res = await fetch(`${DUIX_BASE()}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers || {}),
      },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new DuixError(
        `Duix 调用失败 ${res.status}: ${text.slice(0, 200)}`,
        res.status
      );
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * 提交数字人合成任务
 * @param input.videoBase64 用户上传的真人出镜短视频 base64（10-20s，正面）
 * @param input.text 改写后的口播文案（Duix 内置 TTS 自动合成配音）
 * @param input.cover 可选封面 base64
 */
export async function submitAvatarTask(input: {
  videoBase64: string;
  text: string;
  coverBase64?: string;
}): Promise<DuixSubmitRes> {
  const data = await duixFetch<{ task_id?: string; taskId?: string }>(
    "/api/avatar/submit",
    {
      method: "POST",
      body: JSON.stringify({
        video: input.videoBase64,
        text: input.text,
        cover: input.coverBase64,
      }),
      timeoutMs: 60_000,
    }
  );
  const taskId = data.task_id || data.taskId;
  if (!taskId) {
    throw new DuixError("Duix 未返回 taskId", undefined, "NO_TASK_ID");
  }
  return { taskId };
}

export async function getAvatarStatus(
  taskId: string
): Promise<DuixStatusRes> {
  const data = await duixFetch<{
    status?: string;
    video_url?: string;
    error?: string;
  }>(`/api/avatar/status?task_id=${encodeURIComponent(taskId)}`, {
    method: "GET",
  });
  const status = (data.status || "pending") as DuixStatusRes["status"];
  return {
    status,
    videoUrl: data.video_url,
    error: data.error,
  };
}

export async function waitAvatarDone(
  taskId: string,
  opts: { intervalMs?: number; timeoutMs?: number } = {}
): Promise<DuixStatusRes> {
  const interval = opts.intervalMs ?? 3000;
  const timeout = opts.timeoutMs ?? 180_000;
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const s = await getAvatarStatus(taskId);
    if (s.status === "done" || s.status === "failed") return s;
    await new Promise((r) => setTimeout(r, interval));
  }
  throw new DuixError("Duix 合成超时", undefined, "TIMEOUT");
}
